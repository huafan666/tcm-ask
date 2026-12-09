'use strict'
// 真实浏览器里的模拟点击探针（零依赖，走 CDP）
// ============================================================
// 做什么：在 headless Edge 里打开平台某个页面，模拟点击「外观」里的背景图 / 皮肤，
//        然后读 localStorage、读计算样式、截图对比，判断到底有没有真的换掉。
// 用法（Edge 要先带 --remote-debugging-port 起来）：
//   $env:PROBE_BASE='http://127.0.0.1:3097'; $env:PROBE_CDP='http://127.0.0.1:9223'
//   $env:PROBE_COOKIE='tcm_token=xxxx'; node dev/tools/ui-probe.js /settings
// 参数：第 1 个是页面路径（默认 /settings）
// ============================================================
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const BASE = process.env.PROBE_BASE || 'http://127.0.0.1:3097'
const CDP = process.env.PROBE_CDP || 'http://127.0.0.1:9223'
const COOKIE = process.env.PROBE_COOKIE || ''
const OUT = process.env.PROBE_OUT || path.join(process.cwd(), '.probe')
const PAGE = process.argv[2] || '/settings'
const USER = process.env.PROBE_USER || ''
const PASS = process.env.PROBE_PASS || ''

fs.mkdirSync(OUT, { recursive: true })

// ---------- 登录：拿一个真的 tcm_token（PowerShell 读不到 HttpOnly 的 Set-Cookie，用 node 自己来） ----------
async function loginCookie() {
  if (COOKIE) return COOKIE
  if (!USER) return ''
  try {
    await fetch(BASE + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: USER, password: PASS, displayName: USER, role: 'patient' })
    })
  } catch (_) {}
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS })
  })
  const raw = r.headers.getSetCookie ? r.headers.getSetCookie() : []
  const first = raw[0] || ''
  const cookie = first.split(';')[0]
  console.log('登录:', r.status, cookie ? ('拿到 cookie（' + cookie.length + ' 字符）') : '没拿到 cookie')
  return cookie
}

// ---------- 极简 PNG 解码（只为了算像素差） ----------
function readPng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG')
  let off = 8, ihdr = null
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9] }
    else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  const ch = ihdr.colorType === 2 ? 3 : ihdr.colorType === 6 ? 4 : 1
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const stride = ihdr.width * ch
  const out = Buffer.alloc(ihdr.height * stride)
  let p = 0
  for (let y = 0; y < ihdr.height; y++) {
    const ft = raw[p++]
    const row = raw.subarray(p, p + stride); p += stride
    const cur = out.subarray(y * stride, (y + 1) * stride)
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? cur[x - ch] : 0
      const b = prev ? prev[x] : 0
      const c = prev && x >= ch ? prev[x - ch] : 0
      let v = row[x]
      if (ft === 1) v += a
      else if (ft === 2) v += b
      else if (ft === 3) v += (a + b) >> 1
      else if (ft === 4) {
        const pp = a + b - c
        const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c)
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c)
      }
      cur[x] = v & 0xff
    }
  }
  return { width: ihdr.width, height: ihdr.height, ch, data: out }
}

function diffPng(bufA, bufB) {  const A = readPng(bufA), B = readPng(bufB)
  if (A.width !== B.width || A.height !== B.height) return { note: `尺寸不同 ${A.width}x${A.height} vs ${B.width}x${B.height}` }
  let sum = 0, changed = 0, n = 0
  for (let y = 0; y < A.height; y += 2) {
    for (let x = 0; x < A.width; x += 2) {
      const i = (y * A.width + x) * A.ch
      const la = 0.299 * A.data[i] + 0.587 * A.data[i + 1] + 0.114 * A.data[i + 2]
      const lb = 0.299 * B.data[i] + 0.587 * B.data[i + 1] + 0.114 * B.data[i + 2]
      const d = Math.abs(la - lb)
      sum += d
      if (d > 6) changed++
      n++
    }
  }
  return { meanDiff: sum / n, changedPct: changed / n * 100, pixels: n }
}

// ---------- CDP 客户端 ----------
async function openWs(url) {
  const ws = new WebSocket(url)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = e => rej(new Error('ws 连不上')) })
  let id = 0
  const pending = new Map()
  const logs = []
  ws.onmessage = ev => {
    const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data))
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); return }
    if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push('[console.' + msg.params.type + '] ' + (msg.params.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' '))
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails
      logs.push('[异常] ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text))
    } else if (msg.method === 'Log.entryAdded') {
      logs.push('[log.' + msg.params.entry.level + '] ' + msg.params.entry.text)
    } else if (msg.method === 'Network.responseReceived') {
      const r = msg.params.response
      if (r.status >= 400) logs.push('[HTTP ' + r.status + '] ' + r.url)
    } else if (msg.method === 'Network.loadingFailed') {
      logs.push('[加载失败] ' + msg.params.errorText + ' ' + (msg.params.type || ''))
    }
  }
  const send = (method, params = {}) => {
    const i = ++id
    ws.send(JSON.stringify({ id: i, method, params }))
    return new Promise(res => pending.set(i, res)).then(m => {
      if (m.error) throw new Error(method + ' 失败: ' + m.error.message)
      return m.result
    })
  }
  return { ws, send, logs }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function main() {
  const t = await (await fetch(CDP + '/json/new?about:blank', { method: 'PUT' })).json()
  const { ws, send, logs } = await openWs(t.webSocketDebuggerUrl)
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

  const cookieStr = await loginCookie()
  if (cookieStr) {
    const i = cookieStr.indexOf('=')
    const r = await send('Network.setCookie', {
      name: cookieStr.slice(0, i), value: cookieStr.slice(i + 1),
      domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax'
    })
    console.log('cookie 设置:', JSON.stringify(r))
  }

  const url = BASE + PAGE
  await send('Page.navigate', { url })
  await sleep(2200)

  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) return '【JSError】' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result.value
  }

  const shot = async name => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    const buf = Buffer.from(r.data, 'base64')
    fs.writeFileSync(path.join(OUT, name), buf)
    return buf
  }

  // ---------------- 问诊聊天页（/consult）专项 ----------------
  if (PAGE.indexOf('/consult') === 0) {
    console.log('\n===== 问诊页专项 =====')
    console.log('URL:', await evalJs('location.href'))
    console.log('页标题:', await evalJs('document.title'))
    console.log('聊天区消息数:', await evalJs("document.querySelectorAll('#chat-scroll .msg').length"))
    console.log('页头阶段:', await evalJs("(document.getElementById('stage-badge')||{}).textContent"))
    console.log('快捷答:', await evalJs("[...document.querySelectorAll('#chat-quick .chip')].map(b=>b.textContent).join(' | ')"))
    console.log('右栏卡片数:', await evalJs("document.querySelectorAll('#aside .card').length"))
    console.log('右栏标题:', await evalJs("[...document.querySelectorAll('#aside h3')].map(h=>h.textContent).join(' | ')"))
    const before = await shot('v1-consult.png')
    console.log('墨量:', JSON.stringify(inkStats(before)))

    // 模拟「打字 + 回车」
    console.log('\n模拟输入:', await evalJs(`
      (() => {
        const t = document.getElementById('chat-text')
        if (!t) return '没有输入框'
        t.value = '我怕冷，没有汗，后脖子发僵'
        t.dispatchEvent(new Event('input', { bubbles: true }))
        const b = document.getElementById('btn-send')
        if (!b) return '没有发送按钮'
        b.click()
        return '已发送：' + t.value
      })()
    `))
    await sleep(3500)
    console.log('发送后消息数:', await evalJs("document.querySelectorAll('#chat-scroll .msg').length"))
    console.log('最近一条机器人消息:', String(await evalJs("(() => { const m=[...document.querySelectorAll('#chat-scroll .msg-bot .q-phrase')]; return m.length ? m[m.length-1].textContent : '(没有反问气泡)' })()")).slice(0, 120))
    console.log('发送后快捷答:', await evalJs("[...document.querySelectorAll('#chat-quick .chip')].map(b=>b.textContent).join(' | ')"))
    console.log('发送后阶段:', await evalJs("(document.getElementById('stage-badge')||{}).textContent"))
    const after = await shot('v2-consult-after.png')
    console.log('发送前后像素差:', JSON.stringify(diffPng(before, after)))

    // 连续答「否」，一直答到出结论
    for (let i = 0; i < 130; i++) {
      const clicked = await evalJs(`
        (() => {
          const b = document.querySelectorAll('#chat-quick .chip')[1]
          if (!b) return '没有「是」按钮'
          b.click()
          return '答否'
        })()
      `)
      if (clicked !== '答否') { console.log('第', i + 1, '次:', clicked); break }
      await sleep(320)
      if (i % 10 === 9) console.log('  已答', i + 1, '次，阶段:', await evalJs("(document.getElementById('stage-badge')||{}).textContent"))
      const stage = await evalJs("(document.getElementById('stage-badge')||{}).textContent")
      if (String(stage).indexOf('已出结论') >= 0) { console.log('第', i + 1, '次答「否」后出结论了'); break }
    }
    console.log('结论卡里的方剂:', await evalJs("(() => { const s=document.querySelector('#aside .seal-chip'); return s ? s.textContent.trim() : '(还没有结论)' })()"))
    console.log('依据条目数:', await evalJs("document.querySelectorAll('#aside .chain-item').length"))
    console.log('AI 解释长度:', await evalJs("(() => { const e=document.querySelector('#aside .explain-box'); return e ? e.textContent.length : 0 })()"))
    const done = await shot('v3-consult-result.png')
    console.log('结论后墨量:', JSON.stringify(inkStats(done)))
    console.log('\n截图目录:', OUT)
    if (logs.length) {
      console.log('\n===== 页面报错 / 日志 =====')
      for (const l of logs.slice(0, 20)) console.log('  ' + l)
    } else console.log('\n页面无 console 报错')
    ws.close()
    return
  }

  // ---------------- 画布（/canvas）专项：背景图 + 节点颜色 ----------------
  const isCanvas = PAGE.indexOf('/canvas') === 0
  if (isCanvas) {
    const readVar = n => evalJs(`getComputedStyle(document.documentElement).getPropertyValue('${n}')`)
    console.log('\n===== 画布专项 =====')
    console.log('URL:', await evalJs('location.href'))
    // 回归：老版本把「不用背景」存成了空串 ''，这种也得兜回默认背景图
    await evalJs("localStorage.setItem('tcm.devWallpaper','')")
    await send('Page.reload'); await sleep(3500)
    console.log('「存了空串」时 --wallpaper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper')"))
    await evalJs("localStorage.setItem('tcm.devWallpaper','none')")
    await send('Page.reload'); await sleep(3500)
    console.log('「明确不用背景」时 --wallpaper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper')"))
    await evalJs("localStorage.removeItem('tcm.devWallpaper'); localStorage.removeItem('tcm.devWallpaperOpacity')")
    await send('Page.reload'); await sleep(3500)
    console.log('「从没设过」时 --wallpaper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper')"))
    console.log('节点数（SVG gnode）:', await evalJs("document.querySelectorAll('#canvas .gnode').length"))
    console.log('--wallpaper:', await readVar('--wallpaper'))
    console.log('--wallpaper-opacity:', await readVar('--wallpaper-opacity'))
    console.log('--wallpaper-invert:', await readVar('--wallpaper-invert'))
    console.log('html::before 背景图:', await evalJs("getComputedStyle(document.documentElement,'::before').backgroundImage"))
    console.log('html::before 不透明度:', await evalJs("getComputedStyle(document.documentElement,'::before').opacity"))
    console.log('html::before filter:', await evalJs("getComputedStyle(document.documentElement,'::before').filter"))
    console.log('body 背景:', await evalJs('getComputedStyle(document.body).backgroundColor'))
    console.log('#canvas 背景:', await evalJs("getComputedStyle(document.getElementById('canvas')).backgroundColor"))
    console.log('节点种类色 --k-symptom:', await readVar('--k-symptom'))
    console.log('节点种类色 --k-formula:', await readVar('--k-formula'))
    console.log('三态色 --s-yes/--s-no/--s-unknown:',
      await readVar('--s-yes'), '/', await readVar('--s-no'), '/', await readVar('--s-unknown'))
    console.log('左栏小圆点实际颜色:', await evalJs(`
      (() => {
        const items = [...document.querySelectorAll('.node-item')].slice(0, 5)
        return items.map(it => {
          const d = it.querySelector('.dot')
          return (it.className.match(/kind-[\\w-]+/) || ['?'])[0] + '=' +
            (d ? getComputedStyle(d).backgroundColor : '无dot')
        }).join('  ')
      })()
    `))
    console.log('节点左侧色条实际颜色:', await evalJs(`
      (() => {
        const acc = document.querySelector('#canvas .node-accent')
        return acc ? getComputedStyle(acc).fill : '没画出来'
      })()
    `))
    console.log('操作提示层还在吗:', await evalJs("document.getElementById('keyhelp') ? '还在（不该）' : '已去掉 ✓'"))

    const before = await shot('c1-canvas.png')
    console.log('墨量:', JSON.stringify(inkStats(before)))

    // 点开外观 → 选「远山」
    console.log('\n模拟点击 外观 按钮:', await evalJs("(() => { const b = document.getElementById('btn-appearance'); if (!b) return '没有外观按钮'; b.click(); return '点了' })()"))
    await sleep(700)
    console.log('对话框里的背景片:', await evalJs("[...document.querySelectorAll('#modal-host [data-bg]')].map(b => b.textContent.trim()).join(' | ')"))
    console.log('对话框里的皮肤:', await evalJs("[...document.querySelectorAll('#modal-host [data-skin]')].map(b => b.textContent.trim()).join(' | ')"))
    console.log('点远山:', await evalJs(`
      (() => {
        const b = [...document.querySelectorAll('#modal-host [data-bg]')].find(x => x.textContent.includes('远山'))
        if (!b) return '没找到'
        b.click()
        return '点了 → ' + (b.dataset.bg || '')
      })()
    `))
    await sleep(800)
    console.log('点后 --wallpaper:', await readVar('--wallpaper'))
    console.log('点后 ::before 背景图:', await evalJs("getComputedStyle(document.documentElement,'::before').backgroundImage"))
    const after = await shot('c2-canvas-far.png')
    console.log('换背景像素差:', JSON.stringify(diffPng(before, after)))
    console.log('\n截图目录:', OUT)
    if (logs.length) {
      console.log('\n===== 页面报错 / 日志 =====')
      for (const l of logs.slice(0, 20)) console.log('  ' + l)
    } else console.log('\n页面无 console 报错')
    ws.close()
    return
  }

  // 画面「墨量」统计：平均亮度 + 接近纯黑的像素占比（判断整块黑有没有变多）
  // 写成函数声明，好让它被上面的画布分支提前调用（const 会撞暂时性死区）
  function inkStats(buf) {
    const img = readPng(buf)
    let sum = 0, dark = 0, n = 0
    for (let y = 0; y < img.height; y += 2) {
      for (let x = 0; x < img.width; x += 2) {
        const i = (y * img.width + x) * img.ch
        const lum = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]
        sum += lum; n++
        if (lum < 64) dark++
      }
    }
    return { mean: +(sum / n).toFixed(1), veryDarkPct: +(dark / n * 100).toFixed(2) }
  }

  console.log('\n===== 页面 ' + url + ' =====')
  console.log('URL:', await evalJs('location.href'))
  console.log('标题:', await evalJs('document.title'))

  // ---- 顶部导航 / 头像 / 圆角 / 下滑变纯色（每页通用）----
  console.log('顶部导航:', await evalJs(`(() => {
    const n = document.getElementById('topnav')
    if (!n) return '没有 topnav'
    const cs = getComputedStyle(n)
    return '有 · 导航项 ' + n.querySelectorAll('.nav-item').length + ' 个 · 背景 ' + cs.backgroundColor + ' · 模糊 ' + (cs.backdropFilter || cs.webkitBackdropFilter) + ' · solid=' + n.classList.contains('is-solid')
  })()`))
  console.log('左侧 sidebar 元素:', await evalJs("document.getElementById('sidebar') ? '还在（没移除）' : '已移除 ✓'"))
  console.log('头像:', await evalJs(`(() => {
    const a = document.querySelector('.avatar')
    if (!a) return '没有头像'
    const cs = getComputedStyle(a)
    return 'radius=' + cs.borderRadius + ' · border=' + cs.borderTopWidth + ' ' + cs.borderTopStyle
  })()`))
  console.log('卡片圆角:', await evalJs(`(() => {
    const c = document.querySelector('.card')
    return c ? getComputedStyle(c).borderRadius : '没有卡片'
  })()`))
  await evalJs("window.scrollTo(0, 420)")
  await sleep(400)
  console.log('下滑后导航变纯色:', await evalJs(`(() => {
    const n = document.getElementById('topnav')
    if (!n) return '没有 topnav'
    return n.classList.contains('is-solid') + ' · 背景 ' + getComputedStyle(n).backgroundColor
  })()`))
  await evalJs("window.scrollTo(0, 0)")
  await sleep(300)
  console.log('外观面板 tag 数:', await evalJs("document.querySelectorAll('#appearance-slot .tag').length"))
  console.log('外观面板片段:', String(await evalJs("(document.getElementById('appearance-slot')||{innerHTML:'(没有 #appearance-slot)'}).innerHTML")).replace(/\s+/g, ' ').slice(0, 260))
  console.log('页面文字:', String(await evalJs('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 200))
  console.log('背景图按钮:', await evalJs("[...document.querySelectorAll('#appearance-slot [data-bg]')].map(b=>b.textContent.trim()).join(' | ')"))
  console.log('当前 --wallpaper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper')"))
  console.log('当前 --wallpaper-opacity:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper-opacity')"))
  console.log('当前 --card-alpha:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--card-alpha')"))
  console.log('localStorage.tcm.wallpaper:', String(await evalJs("localStorage.getItem('tcm.wallpaper')")).slice(0, 120))
  console.log('body 背景色:', await evalJs('getComputedStyle(document.body).backgroundColor'))
  console.log('html::before 背景图:', await evalJs("getComputedStyle(document.documentElement,'::before').backgroundImage"))
  console.log('html::before 不透明度:', await evalJs("getComputedStyle(document.documentElement,'::before').opacity"))

  const before = await shot('01-before.png')

  // ---- 模拟点击「远山」----
  const clicked = await evalJs(`
    (() => {
      const btn = [...document.querySelectorAll('#appearance-slot [data-bg]')].find(b => b.textContent.includes('远山'))
      if (!btn) return '没找到远山按钮'
      btn.click()
      return '点了：' + btn.textContent.trim() + ' → data-bg=' + btn.dataset.bg
    })()
  `)
  console.log('\n模拟点击:', clicked)
  await sleep(900)

  console.log('点后 --wallpaper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper')"))
  console.log('点后 localStorage.tcm.wallpaper:', String(await evalJs("localStorage.getItem('tcm.wallpaper')")).slice(0, 120))
  console.log('点后 ::before 背景图:', await evalJs("getComputedStyle(document.documentElement,'::before').backgroundImage"))
  console.log('选中态 tag:', await evalJs("document.querySelector('#appearance-slot .tag.active')?.textContent.trim()"))
  const after = await shot('02-after-far-mountain.png')

  // ---- 拖强度到 100% ----
  await evalJs(`
    (() => {
      const r = document.querySelector('#appearance-slot #wp-op')
      if (!r) return '没有强度滑块'
      r.value = '100'
      r.dispatchEvent(new Event('input', { bubbles: true }))
      return '强度拖到 100%'
    })()
  `)
  await sleep(320)
  console.log('\n强度 100% 后 --wallpaper-opacity:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper-opacity')"))
  const after100 = await shot('03-opacity-100.png')

  // ---- 点一下皮肤：夜 ----
  const skinClicked = await evalJs(`
    (() => {
      const b = [...document.querySelectorAll('#appearance-slot [data-skin]')].find(x => x.textContent.includes('夜'))
      if (!b) return '没有夜皮肤'
      b.click()
      return '点了皮肤：' + b.textContent.trim()
    })()
  `)
  console.log('模拟点击:', skinClicked)
  await sleep(700)
  console.log('夜皮 --ink:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--ink')"))
  console.log('夜皮 --paper:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--paper')"))
  console.log('夜皮 --wallpaper-invert:', await evalJs("getComputedStyle(document.documentElement).getPropertyValue('--wallpaper-invert')"))
  const night = await shot('04-night.png')

  console.log('\n===== 像素对比 =====')
  console.log('墨量（默认外观）:', JSON.stringify(inkStats(before)))
  console.log('墨量（换远山后）:', JSON.stringify(inkStats(after)))
  console.log('换背景前 → 换背景后:', JSON.stringify(diffPng(before, after)))
  console.log('换背景后 → 强度 100%:', JSON.stringify(diffPng(after, after100)))
  console.log('强度 100% → 夜皮肤:', JSON.stringify(diffPng(after100, night)))
  console.log('\n截图目录:', OUT)

  // ---- 顺手看一眼首页（按钮最多的一页）----
  try {
    await send('Page.navigate', { url: BASE + '/settings' })
    await sleep(320)
    await evalJs("(() => { const b=[...document.querySelectorAll('#appearance-slot [data-skin]')].find(x=>x.textContent.includes('白')); if(b) b.click(); return 'reset 白' })()")
    await sleep(400)
    await send('Page.navigate', { url: BASE + '/' })
    await sleep(1800)
    const home = await shot('05-home.png')
    console.log('墨量（首页）:', JSON.stringify(inkStats(home)))
    const btns = await evalJs(`
      (() => {
        const all = [...document.querySelectorAll('.btn, .nav-cta, .tag')]
        const solid = all.filter(b => {
          const bg = getComputedStyle(b).backgroundColor
          const m = bg.match(/rgba?\\((\\d+), ?(\\d+), ?(\\d+)/)
          if (!m) return false
          const lum = 0.299 * +m[1] + 0.587 * +m[2] + 0.114 * +m[3]
          return lum < 80 && !/rgba\\([^)]*,\\s*0(\\.\\d+)?\\)$/.test(bg)
        })
        return '页面上 ' + all.length + ' 个按钮/标签，其中实心深色 ' + solid.length + ' 个'
      })()
    `)
    console.log('按钮普查（渲染后）:', btns)
  } catch (e) { console.log('首页截图失败:', e.message) }

  // ---- 三种按钮皮肤各截一张，看实心/描边的差别 ----
  try {
    await send('Page.navigate', { url: BASE + '/settings' })
    await sleep(1600)
    for (const id of ['seal', 'line', 'wash']) {
      const r = await evalJs(`
        (() => {
          const b = document.querySelector('#btn-style-picker [data-btn-style="${id}"]')
          if (!b) return '没有按钮样式 ${id}'
          b.click()
          const p = document.querySelector('#appearance-slot .btn-primary')
          const cs = p ? getComputedStyle(p) : null
          return '点了 ' + b.textContent.trim() + ' | html[data-btn-style]=' + document.documentElement.dataset.btnStyle +
            (cs ? ' | 选中按钮 bg=' + cs.backgroundColor + ' border=' + cs.borderColor + ' color=' + cs.color + ' shadow=' + (cs.boxShadow === 'none' ? '无' : '有') : '')
        })()
      `)
      console.log('按钮皮肤:', r)
      await sleep(500)
      const buf = await shot('10-btn-' + id + '.png')
      console.log('  墨量:', JSON.stringify(inkStats(buf)))
    }
  } catch (e) { console.log('按钮皮肤检查失败:', e.message) }

  if (logs.length) {
    console.log('\n===== 页面里的报错 / 日志 =====')
    for (const l of logs.slice(0, 30)) console.log('  ' + l)
  } else {
    console.log('\n页面无 console 报错')
  }

  ws.close()
}

main().catch(e => { console.error('探针失败:', e.message); process.exit(1) })
