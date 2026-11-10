'use strict'
// dev/mech-uitest.js
// ============================================================
// 因果事件画布（/mech.html）的无浏览器集成测试。
//
// 静态体检（checkui）只能查出 id 拼错、import 对不上；画布的交互逻辑
// ——拖节点、从圆点拖连线、选中后生成检视器——只有真跑一遍才知道有没有
// 运行时错误。这里用极简 DOM 仿真 + 真实的 data/mechanism 示例数据，
// 把交互路径实际走一遍。
//
// 用法： node dev/mech-uitest.js
// ============================================================

const path = require('node:path')
const mech = require('./lib/mech')
const { loadAll } = require(path.join(mech.ROOT, 'core', 'loader'))

let pass = 0
const failures = []
function ok(name, fn) {
  try {
    fn()
    pass++
    console.log('  ✓ ' + name)
  } catch (e) {
    failures.push(name + ' → ' + e.message)
    console.log('  ✗ ' + name + '  → ' + e.message)
  }
}
function assert(c, msg) { if (!c) throw new Error(msg || '断言失败') }

// ------------------------------------------------------------
// 极简 DOM 仿真（只需要画布用到的那部分）
// ------------------------------------------------------------

function makeClassList() {
  const set = new Set()
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    toggle: (c, f) => {
      const want = f === undefined ? !set.has(c) : !!f
      if (want) set.add(c); else set.delete(c)
      return want
    },
    contains: c => set.has(c),
    get length() { return set.size },
    _set: set
  }
}

const SVGNS = 'http://www.w3.org/2000/svg'

class El {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase()
    this.children = []
    this.attrs = {}
    this.style = {}
    this.dataset = {}
    this.classList = makeClassList()
    this._html = ''
    this._text = ''
    this._l = {}                 // 事件表
    this._parent = null
    this.value = ''
    this.checked = false
    this.clientWidth = 1280
    this.clientHeight = 800
    this.isContentEditable = false
  }
  get parentElement() { return this._parent }
  set parentElement(v) { this._parent = v }
  get innerHTML() { return this._html }
  set innerHTML(v) { this._html = String(v == null ? '' : v); this.children = [] }
  get textContent() { return this._text }
  // 真实 DOM 里 textContent = '' 会把所有子节点清掉，画布靠这个清层
  set textContent(v) {
    this._text = String(v == null ? '' : v)
    if (!this._text) this.children = []
  }
  appendChild(c) {
    if (c && c.__frag) { [...c.children].forEach(x => this.appendChild(x)); c.children = []; return c }
    this.children.push(c)
    if (c) c.parentElement = this
    return c
  }
  removeChild(c) { this.children = this.children.filter(x => x !== c); return c }
  remove() { if (this._parent) this._parent.removeChild(this) }
  setAttribute(k, v) {
    this.attrs[k] = String(v)
    if (k === 'id') this.id = String(v)
    if (k === 'class') {
      this.classList._set.clear()
      String(v).split(/\s+/).filter(Boolean).forEach(x => this.classList._set.add(x))
    }
    // 真实 DOM 里 setAttribute('data-x') 会同步进 dataset.x，画布全靠 dataset 取 id
    if (k.indexOf('data-') === 0) {
      const prop = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())
      this.dataset[prop] = String(v)
    }
  }
  getAttribute(k) {
    if (k === 'class') return [...this.classList._set].join(' ')
    return this.attrs[k] === undefined ? null : this.attrs[k]
  }
  removeAttribute(k) { delete this.attrs[k] }
  addEventListener(type, fn) { (this._l[type] = this._l[type] || []).push(fn) }
  removeEventListener() {}
  dispatchEvent() { return true }
  focus() {}
  blur() {}
  click() {}
  querySelector() { return null }
  querySelectorAll() { return [] }
  /** 支持两种选择器：[data-x] 属性和 .class 类名 */
  closest(sel) {
    const s = String(sel).trim()
    let match = null
    if (/^\[([\w-]+)\]$/.test(s)) {
      const key = /^\[([\w-]+)\]$/.exec(s)[1]
      match = el => (el.dataset && el.dataset[key] !== undefined) || (el.attrs && el.attrs[key] !== undefined)
    } else if (/^\.[\w-]+$/.test(s)) {
      const cls = s.slice(1)
      match = el => !!(el.classList && el.classList.contains(cls))
    } else {
      return null
    }
    let cur = this
    while (cur) {
      if (match(cur)) return cur
      cur = cur._parent
    }
    return null
  }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1280, height: 800, right: 1280, bottom: 800 } }
}

const registry = new Map()
function stubEl(id) {
  if (!registry.has(id)) {
    const e = new El('div')
    e.id = id
    registry.set(id, e)
  }
  return registry.get(id)
}

const docListeners = {}
const document = {
  createElement: t => new El(t),
  createElementNS: (ns, t) => new El(t),
  createDocumentFragment: () => { const f = new El('fragment'); f.__frag = true; return f },
  getElementById: stubEl,
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn) },
  removeEventListener() {},
  body: new El('body'),
  documentElement: new El('html'),
  activeElement: null,
  elementFromPoint: () => global.__fromPoint || null
}

global.document = document
global.window = global
// 仿真成「平台里的 /mech/」这一入口：页面要据此把顶栏的返回按钮改指 /canvas/，
// 并亮出「平台首页」。dev 端 /mech.html 走的是 else 分支，保持 ./index.html。
global.location = { pathname: '/mech/', href: 'http://127.0.0.1:3095/mech/', search: '' }
global.addEventListener = (t, fn) => { (global.__wl = global.__wl || {}); (global.__wl[t] = global.__wl[t] || []).push(fn) }
global.removeEventListener = () => {}
global.confirm = () => true
global.alert = () => {}
if (!global.Event) global.Event = class Event { constructor(t) { this.type = t } }

// fetch → 直接接到真实的存储层和示例文件，不启服务器
const example = mech.loadExample('mahuang_tang')
const refBundle = (() => {
  const { registry: reg, byKind } = loadAll(path.join(mech.ROOT, 'plugins'))
  const pick = kinds => kinds.flatMap(k => byKind[k] || [])
    .map(n => ({ name: n, title: (reg[n] && reg[n].title) || n }))
  return { symptoms: pick(['symptom', 'symptom_group', 'pulse']), formulas: pick(['formula']) }
})()

global.fetch = async (url) => {
  const u = new URL(String(url), 'http://127.0.0.1:3090')
  let data
  switch (u.pathname) {
    case '/api/mech/load':
      data = Object.assign({ ok: true, file: 'data/mechanism/graph.json', examples: [] }, JSON.parse(JSON.stringify(example)))
      break
    case '/api/mech/refs':
      data = Object.assign({ ok: true }, refBundle)
      break
    case '/api/mech/example':
      data = Object.assign({ ok: true }, JSON.parse(JSON.stringify(example)))
      break
    case '/api/mech/save':
      data = { ok: true, file: 'data/mechanism/graph.json', counts: mech.counts(example) }
      break
    default:
      data = { ok: false, error: '测试未实现：' + u.pathname }
  }
  return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) }
}

function fireWin(type, ev) {
  for (const fn of ((global.__wl || {})[type] || [])) fn(ev)
}
function fireEl(el, type, ev) {
  for (const fn of ((el._l || {})[type] || [])) fn(ev)
}
function mouseEv(target, extra) {
  return Object.assign({
    target, button: 0, clientX: 100, clientY: 100,
    altKey: false, shiftKey: false, ctrlKey: false, metaKey: false,
    preventDefault() {}, stopPropagation() {}
  }, extra || {})
}

// ------------------------------------------------------------
// 跑测试
// ------------------------------------------------------------

const url = 'file:///' + path.join(__dirname, 'public', 'js', 'mech.js').replace(/\\/g, '/')

;(async () => {
  console.log('=== 因果事件画布 · 交互集成测试（DOM 仿真，无浏览器）===\n')

  await import(url)
  // 顶层写的是 export，所以这里能拿到命名导出；画布的路径识别单独测（见第 7 段）
  const mod = await import(url)
  // boot() 里有两层 await，让出几个 tick 等它跑完
  for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 5))

  const svg = stubEl('mech-canvas')
  const layerNodes = stubEl('layer-nodes')
  const layerEdges = stubEl('layer-edges')
  const tabNode = stubEl('mech-tab-node')
  const tabEdge = stubEl('mech-tab-edge')

  console.log('--- 1. 启动与首帧渲染 ---')
  ok('启动了，没有抛错', () => assert(layerNodes.children.length > 0, 'layer-nodes 是空的'))
  ok(`示例的 ${example.nodes.length} 个节点全部画出来`, () => {
    assert(layerNodes.children.length === example.nodes.length,
      `画了 ${layerNodes.children.length} 个，期望 ${example.nodes.length}`)
  })
  ok(`示例的 ${example.edges.length} 条边全部画出来`, () => {
    assert(layerEdges.children.length === example.edges.length,
      `画了 ${layerEdges.children.length} 条，期望 ${example.edges.length}`)
  })
  ok('每个节点都带 data-node', () => {
    const nodes = layerNodes.children.filter(g => g.closest('[data-node]'))
    assert(nodes.length === example.nodes.length, `只有 ${nodes.length} 个带 data-node`)
  })
  ok('每个节点都有 transform（位置）', () => {
    const bad = layerNodes.children.filter(g => !/^translate\(-?\d+,-?\d+\)$/.test(String(g.attrs.transform || '')))
    assert(bad.length === 0, `${bad.length} 个节点缺 transform，例如 "${bad[0] && bad[0].attrs.transform}"`)
  })
  ok('每条边都有 data-edge 且有 path', () => {
    for (const g of layerEdges.children) {
      const p = g.children.find(c => c.attrs && c.attrs['data-edge'])
      assert(p, '有边没有 data-edge')
      assert(/^M/.test(String(p.attrs.d)), '边没有 path 数据，d=' + p.attrs.d)
    }
  })
  ok('可观测节点带「观」角标', () => {
    const obs = example.nodes.filter(n => n.observable)
    assert(obs.length > 0, '示例里没有可观测节点')
    const texts = layerNodes.children.flatMap(g => g.children.filter(c => c.classList.contains('node-badge')))
    assert(texts.length >= obs.length, `角标只有 ${texts.length} 个，期望至少 ${obs.length}`)
  })
  ok('状态栏写上了节点/边数量', () => {
    const s = stubEl('status-zoom').textContent
    assert(s.includes(String(example.nodes.length)), '状态栏没写节点数：' + s)
  })
  ok('在平台的 /mech/ 下，顶栏返回按钮改指条文画布', () => {
    const b = stubEl('btn-goto-plugins')
    assert(b.href === '/canvas/', 'href 还是 ' + b.href)
    assert(b.textContent === '条文画布', '文字还是 ' + b.textContent)
  })
  ok('在平台的 /mech/ 下，会亮出「平台首页」', () => {
    assert(!stubEl('btn-goto-home').classList.contains('hidden'), '还藏着')
  })
  ok('在平台的 /mech/ 下，标题标明是平台管理员', () => {
    assert(stubEl('mech-host').textContent === '平台 · 管理员', '实际是 ' + stubEl('mech-host').textContent)
  })

  console.log('\n--- 2. 选中节点 → 生成检视器 ---')
  const firstG = layerNodes.children[0]
  const firstId = firstG.dataset.node
  const firstNode = example.nodes.find(n => n.id === firstId)
  ok('mousedown 节点后被选中', () => {
    fireEl(svg, 'mousedown', mouseEv(firstG))
    assert(firstG.classList.contains('sel') || layerNodes.children.some(g => g.classList.contains('sel')),
      '节点没有被标成 sel')
  })
  ok('检视器渲染出名称输入框', () => {
    assert(tabNode.innerHTML.includes('data-f="title"'), '检视器里没有 title 字段')
    assert(tabNode.innerHTML.includes('data-f="states"'), '检视器里没有 states 字段')
  })
  ok('检视器回填了这个节点的真实标题', () => {
    assert(tabNode.innerHTML.includes(firstNode.title), '检视器里没有出现「' + firstNode.title + '」')
  })
  ok('检视器列出了它的边', () => {
    const incCount = example.edges.filter(e => e.to === firstId).length
    const outCount = example.edges.filter(e => e.from === firstId).length
    if (incCount + outCount === 0) return
    assert(tabNode.innerHTML.includes('data-goto='), '有边却没列出边')
  })

  console.log('\n--- 3. 拖节点 ---')
  let movedG = null
  ok('拖动改变了坐标', () => {
    const before = String(layerNodes.children.find(g => g.dataset.node === firstId).attrs.transform)
    fireEl(svg, 'mousedown', mouseEv(layerNodes.children.find(g => g.dataset.node === firstId)))
    fireWin('mousemove', mouseEv(svg, { clientX: 300, clientY: 300 }))
    fireWin('mouseup', mouseEv(svg, { clientX: 300, clientY: 300 }))
    movedG = layerNodes.children.find(g => g.dataset.node === firstId)
    assert(movedG, '拖完之后节点不见了')
    assert(String(movedG.attrs.transform) !== before,
      `坐标没变，还是 ${before}`)
  })

  console.log('\n--- 4. 从圆点拖出连线 ---')
  ok('拖到另一个节点上新增了一条边', () => {
    const srcG = layerNodes.children.find(g => g.dataset.node === firstId)
    const port = srcG.children.find(c => c.dataset && c.dataset.port)
    assert(port, '节点上没有连接点')
    const targetG = layerNodes.children.find(g =>
      g.dataset.node !== firstId &&
      // 已有的边不能重复建，挑一个还没有连过的目标
      !example.edges.some(e => e.from === firstId && e.to === g.dataset.node))
    assert(targetG, '找不到另一个还没连过的节点')
    const before = layerEdges.children.length
    fireEl(svg, 'mousedown', mouseEv(port))
    fireWin('mousemove', mouseEv(svg, { clientX: 500, clientY: 120 }))
    global.__fromPoint = targetG
    fireWin('mouseup', mouseEv(svg, { clientX: 500, clientY: 120 }))
    global.__fromPoint = null
    assert(layerEdges.children.length === before + 1,
      `边数从 ${before} 变成 ${layerEdges.children.length}，没有 +1`)
  })
  ok('新边进了检视器（可以立刻改逻辑）', () => {
    assert(tabEdge.innerHTML.includes('data-logic='), '边的检视器里没有逻辑选择')
    assert(tabEdge.innerHTML.includes('data-f="guard"'), '边的检视器里没有条件字段')
  })
  ok('边的检视器能设源头状态 / 可计算禁忌', () => {
    assert(tabEdge.innerHTML.includes('data-f="fromState"'), '缺 fromState（源头状态触发条件）')
    assert(tabEdge.innerHTML.includes('data-f="guardNode"'), '缺 guardNode（可计算禁忌）')
    assert(tabEdge.innerHTML.includes('data-f="guardState"'), '缺 guardState')
  })

  console.log('\n--- 5. 换一条边的逻辑 ---')
  ok('切换成「可能」后画布重画且不再抛错', () => {
    const before = layerEdges.children.length
    const btn = new El('button')
    btn.dataset.logic = 'possible'
    fireEl(tabEdge, 'click', mouseEv(btn))
    assert(layerEdges.children.length === before, '画布被画坏了')
    assert(tabEdge.innerHTML.includes('data-logic="possible"'), '逻辑没有切过去')
  })

  console.log('\n--- 6. 键盘与保存 ---')
  ok('Delete 不抛错', () => {
    const btn = new El('button')
    btn.dataset.act = 'del-edge'
    fireEl(tabEdge, 'click', mouseEv(btn))
  })
  ok('Ctrl+S 保存不抛错', () => {
    fireWin('keydown', mouseEv(new El('div'), { key: 's', ctrlKey: true }))
  })
  ok('F 适应窗口不抛错', () => {
    fireWin('keydown', mouseEv(new El('div'), { key: 'f' }))
  })

  console.log('\n--- 7. 开发端入口 /mech.html 不能被误当成平台 ---')
  // 这里有个真实的坑：/mech.html 也以 '/mech' 开头，
  // 早期用 startsWith('/mech') 判断，会把开发端的返回按钮错指到平台上才有的 /canvas/。
  {
    ok('导出了 adaptHostChrome（供测试直接喂路径）', () => {
      assert(typeof mod.adaptHostChrome === 'function', '没有导出 adaptHostChrome')
    })
    const withPath = p => {
      global.location.pathname = p
      mod.adaptHostChrome()
    }

    withPath('/mech.html')
    ok('开发端 /mech.html：返回按钮仍指插件画布', () => {
      const b = stubEl('btn-goto-plugins')
      assert(b.href === './index.html', 'href 变成了 ' + b.href)
      assert(b.textContent === '插件画布', '文字变成了 ' + b.textContent)
    })
    ok('开发端 /mech.html：隐藏「平台首页」', () => {
      assert(stubEl('btn-goto-home').classList.contains('hidden'), '平台首页没藏起来')
    })
    ok('开发端 /mech.html：标题不写平台', () => {
      assert(stubEl('mech-host').textContent === '管理员', '实际是 ' + stubEl('mech-host').textContent)
    })

    withPath('/mech')
    ok('平台 /mech（不带斜杠）也认得出是平台', () => {
      assert(stubEl('btn-goto-plugins').href === '/canvas/', 'href 是 ' + stubEl('btn-goto-plugins').href)
      assert(!stubEl('btn-goto-home').classList.contains('hidden'), '平台首页没亮出来')
    })
    withPath('/mech/')
    ok('平台 /mech/ 认得出是平台', () => {
      assert(stubEl('mech-host').textContent === '平台 · 管理员', '实际是 ' + stubEl('mech-host').textContent)
    })
    withPath('/')
    ok('平台首页 / 上不当成画布页', () => {
      assert(stubEl('btn-goto-plugins').href === './index.html', 'href 是 ' + stubEl('btn-goto-plugins').href)
    })
  }

  console.log('\n--- 8. 推演面板 ---')
  {
    const tabsEl = stubEl('mech-tabs')
    const tabSim = stubEl('mech-tab-sim')
    const idOf = title => {
      const n = example.nodes.find(x => x.title === title)
      assert(n, '示例里没有「' + title + '」')
      return n.id
    }
    const clickAt = (host, ds) => {
      const el = new El('div')
      // 必须走 setAttribute，仿真器里只有它才会同时写进 dataset 和 attrs，
      // closest('[data-xxx]') 才认得出（真实 DOM 里两者本来就是同一件事）
      for (const k of Object.keys(ds)) el.setAttribute('data-' + k, String(ds[k]))
      fireEl(host, 'click', mouseEv(el))
    }

    ok('点「推演」页签能打开面板', () => {
      const btn = new El('button')
      btn.dataset.tab = 'sim'
      btn.classList.add('tab')
      fireEl(tabsEl, 'click', mouseEv(btn))
      assert(!tabSim.classList.contains('hidden'), '面板还藏着')
      assert(tabSim.innerHTML.includes('① 假设'), '面板没渲染出来：' + tabSim.innerHTML.slice(0, 120))
      assert(tabSim.innerHTML.includes('② 观测'), '缺少观测区')
      assert(tabSim.innerHTML.includes('③ 用药'), '缺少用药区')
    })

    ok('空跑一次：没有假设 → 全静（这就是「正常」）', () => {
      clickAt(tabSim, { act: 'run' })
      assert(tabSim.innerHTML.includes('推演过程'), '没出推演过程')
      assert(tabSim.innerHTML.includes('全静'), '空跑不该推出任何异常')
      const live = stubEl('layer-nodes').children.filter(g => g.classList.contains('sim-abnormal'))
      assert(live.length === 0, live.length + ' 个节点被点亮了')
    })

    ok('注入「寒邪袭表」后推演，异常按轮次往下传', () => {
      stubEl('sim-inject-node').value = idOf('寒邪袭表')
      stubEl('sim-inject-state').value = ''
      clickAt(tabSim, { act: 'inject' })
      assert(tabSim.innerHTML.includes('第 1 轮'), '没有轮次')
      assert(tabSim.innerHTML.includes('第 2 轮'), '没有第 2 轮（传播没走开）')
      assert(tabSim.innerHTML.includes('腠理开合'), '过程里没有腠理')
    })

    ok('画布跟着变色：出现 sim-abnormal / sim-normal', () => {
      const nodes = stubEl('layer-nodes').children
      const bad = nodes.filter(g => g.classList.contains('sim-abnormal'))
      const good = nodes.filter(g => g.classList.contains('sim-normal'))
      assert(bad.length > 0, '没有被标成异常的节点')
      assert(good.length > 0, '没有被标成正常的节点')
      assert(bad.length + good.length > 0, '一个都没着色')
    })

    ok('把「无汗」标成正常 → 报「打脸」（必然的果没出现）', () => {
      clickAt(tabSim, { ob: idOf('无汗'), val: 'normal' })
      assert(tabSim.innerHTML.includes('打脸') || tabSim.innerHTML.includes('假设被推翻'),
        '没报矛盾：' + tabSim.innerHTML.slice(0, 300))
    })

    ok('观测对照里列出了「无汗」', () => {
      assert(tabSim.innerHTML.includes('无汗'), '对照表没有无汗')
    })

    ok('复位后画布回到手动状态（不再有 sim 着色）', () => {
      clickAt(tabSim, { act: 'reset' })
      const anySim = stubEl('layer-nodes').children.filter(g =>
        g.classList.contains('sim-abnormal') || g.classList.contains('sim-possible') || g.classList.contains('sim-normal'))
      assert(anySim.length === 0, '还有 ' + anySim.length + ' 个节点带着推演着色')
      assert(tabSim.innerHTML.includes('还没推演'), '复位后面板没回到初始态')
    })

    ok('撤销假设后不会残留', () => {
      stubEl('sim-inject-node').value = idOf('寒邪袭表')
      clickAt(tabSim, { act: 'inject' })
      assert(tabSim.innerHTML.includes('第 1 轮'), '注入后没出轮次')
      clickAt(tabSim, { act: 'uninject', i: '0' })
      assert(tabSim.innerHTML.includes('全静'), '撤销后还有异常')
    })
  }

  console.log('\n--- 9. 机体状态快照（正常 → 病态 → 药后） ---')
  {
    const tabSim = stubEl('mech-tab-sim')
    const clickAt = (host, ds) => {
      const el = new El('div')
      for (const k of Object.keys(ds)) el.setAttribute('data-' + k, String(ds[k]))
      fireEl(host, 'click', mouseEv(el))
    }

    ok('示例自带的四个状态都列出来了', () => {
      assert(example.scenarios && example.scenarios.length === 4,
        '示例里只有 ' + ((example.scenarios || []).length) + ' 个状态')
      for (const s of example.scenarios) {
        assert(tabSim.innerHTML.includes(s.name), '面板上没有状态「' + s.name + '」')
      }
    })

    ok('切到「寒邪袭表」→ 画布变成病态', () => {
      const scn = example.scenarios.find(s => s.name === '寒邪袭表')
      clickAt(tabSim, { scn: scn.id })
      const bad = stubEl('layer-nodes').children.filter(g => g.classList.contains('sim-abnormal'))
      assert(bad.length > 0, '切过去之后没有任何节点异常')
      assert(tabSim.innerHTML.includes('寒邪袭表'), '状态没高亮')
    })

    ok('切到「麻黄汤后」→ 异常被扭回来（画布上异常节点变少）', () => {
      const sick = stubEl('layer-nodes').children.filter(g => g.classList.contains('sim-abnormal')).length
      const scn = example.scenarios.find(s => s.name === '麻黄汤后')
      clickAt(tabSim, { scn: scn.id })
      const after = stubEl('layer-nodes').children.filter(g => g.classList.contains('sim-abnormal')).length
      assert(after < sick, `病态 ${sick} 个异常 → 药后 ${after} 个，没扭回来`)
    })

    ok('出现并排对比表，且列出有差异的节点', () => {
      assert(tabSim.innerHTML.includes('状态对比'), '没有对比表')
      assert(tabSim.innerHTML.includes('腠理开合'), '对比表里没有腠理')
      assert(tabSim.innerHTML.includes('cmp-up'), '没有「扭转回来」的 ↑ 标记')
    })

    ok('四个状态齐全时，对比表每行是 4 列', () => {
      const m = /class="cmp-row cmp-head">([\s\S]*?)<\/div>/.exec(tabSim.innerHTML)
      assert(m, '读不到表头')
      const cols = (m[1].match(/cmp-cell/g) || []).length
      assert(cols === example.scenarios.length, '表头 ' + cols + ' 列，应该是 ' + example.scenarios.length)
    })

    ok('复位不影响已经存下来的状态', () => {
      clickAt(tabSim, { act: 'reset' })
      assert(tabSim.innerHTML.includes('机体正常'), '复位把状态弄丢了')
    })
  }

  console.log('\n============================================')
  console.log(`集成测试：${pass} 通过，${failures.length} 失败`)
  if (failures.length) {
    for (const f of failures) console.log('  ✗ ' + f)
    process.exitCode = 1
  } else {
    console.log('全部通过 ✓')
  }
})()
