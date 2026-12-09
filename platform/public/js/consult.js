// platform/public/js/consult.js
// ============================================================
// 问诊页：左边一列只有导航（问诊 / 记录 / 统计），右边整片都是聊天
//   · 聊天照微信：自己说的话在右、引擎在左、带头像和时��、等待时三个跳点
//   · 反问可以直接按 1 是 / 2 否 / 3 不清楚（不用鼠标）
//   · 结论、依据、AI 解释全部留在聊天流里（不占右栏），右边空间全给对话
// ============================================================
import { api } from './api.js'
import { bootShell, esc, timeAgo, toast, $ } from './shell.js'

const shell = await bootShell('consult')
const user = shell.user

const $scroll = $('#chat-scroll')
const $quick = $('#chat-quick')
const $text = $('#chat-text')
const $send = $('#btn-send')
const $subnav = $('#consult-subnav')

let sid = null
let finished = false
let busy = false
let pendingQ = null
let stateLines = []
let resultData = null
let chainData = null
let myHistory = []
let currentView = 'chat'
let hasLLM = false

// ============================================================
// 视图切换
// ============================================================
function setView(name) {
  currentView = name
  for (const v of ['chat', 'records', 'stats']) {
    const el = document.getElementById('view-' + v)
    if (el) el.classList.toggle('active', v === name)
  }
  $subnav.querySelectorAll('.subitem').forEach(b => b.classList.toggle('active', b.dataset.view === name))
  if (name === 'chat') { $text.focus(); scrollBottom() }
  if (name === 'records') renderRecords()
  if (name === 'stats') renderStats()
}

$subnav.addEventListener('click', e => {
  const b = e.target.closest('.subitem')
  if (b) setView(b.dataset.view)
})

// ============================================================
// 聊天渲染
// ============================================================
/** 缓动滚到底：不再瞬间跳，220ms 三次方缓出（消息多也不会追不上） */
let scrollAnim = 0
function scrollBottom(smooth) {
  const target = () => Math.max(0, $scroll.scrollHeight - $scroll.clientHeight)
  if (!smooth || typeof requestAnimationFrame !== 'function') {
    $scroll.scrollTop = target()
    return
  }
  if (scrollAnim) cancelAnimationFrame(scrollAnim)
  const from = $scroll.scrollTop
  const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
  const dur = 220
  const ease = t => 1 - Math.pow(1 - t, 3)
  const step = () => {
    const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    const k = Math.min(1, (now - t0) / dur)
    $scroll.scrollTop = from + (target() - from) * ease(k)
    if (k < 1) scrollAnim = requestAnimationFrame(step)
    else scrollAnim = 0
  }
  scrollAnim = requestAnimationFrame(step)
}

/** 打字点 → 真内容：先淡出再淡入，不硬切 */
function swapBubble(node, html) {
  const bubble = node && node.querySelector ? node.querySelector('.msg-bubble') : null
  if (!bubble) { if (node && node.remove) node.remove(); return addMsg('bot', html) }
  bubble.classList.remove('is-in')
  bubble.classList.add('is-swapping')
  setTimeout(() => {
    bubble.innerHTML = html
    bubble.classList.remove('is-swapping')
    bubble.classList.add('is-in')
    const body = node.querySelector('.msg-body')
    if (body && !body.querySelector('.msg-time')) {
      const t = document.createElement('div')
      t.className = 'msg-time'
      t.textContent = hhmm()
      body.appendChild(t)
    }
    scrollBottom(true)
  }, 140)
}
function hhmm() {
  try { return new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) } catch (_) { return '' }
}

function avatarHtml(role) {
  if (role === 'me') {
    return user && user.avatar
      ? `<div class="msg-av"><img src="${esc(user.avatar)}" alt=""></div>`
      : `<div class="msg-av msg-av-me">${esc(((user && user.displayName) || '我').slice(0, 1))}</div>`
  }
  return `<div class="msg-av msg-av-bot">辨</div>`
}

function addMsg(role, html, opts = {}) {
  const wrap = document.createElement('div')
  wrap.className = 'msg msg-' + role
  if (role === 'sys') {
    wrap.innerHTML = `<div class="msg-sys">${html}</div>`
  } else {
    wrap.innerHTML = avatarHtml(role) +
      `<div class="msg-body"><div class="msg-bubble">${html}</div>` +
      (opts.time === false ? '' : `<div class="msg-time">${hhmm()}</div>`) +
      `</div>`
  }
  $scroll.appendChild(wrap)
  scrollBottom()
  return wrap
}

function addTyping() {
  return addMsg('bot', '<span class="typing"><i></i><i></i><i></i></span>', { time: false })
}

function setQuick(items) {
  $quick.innerHTML = ''
  if (!items || !items.length) { $quick.classList.add('hidden'); return }
  $quick.classList.remove('hidden')
  for (const it of items) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'chip' + (it.kind === 'primary' ? ' chip-primary' : it.kind === 'ghost' ? ' chip-ghost' : '')
    b.innerHTML = it.key ? `<b class="chip-key">${it.key}</b>${esc(it.label)}` : esc(it.label)
    b.addEventListener('click', () => send(it.value))
    $quick.appendChild(b)
  }
}

// ============================================================
// 反问 / 结论
// ============================================================
function askQuestion(q) {
  pendingQ = q
  if (!q) { setQuick([]); return }
  const kindTag = q.isGroup ? '部位 / 大类粗筛' : q.isSystem ? (q.systemTitle || '整体方向') : '具体症状'
  const cand = q.candidates ? ' · 还剩 ' + q.candidates + ' 条候选' : ''
  addMsg('bot',
    '<div class="q-card">' +
    '<div class="q-tag">' + esc(kindTag) + esc(cand) + '</div>' +
    '<div class="q-phrase">' + esc(q.phrase || q.title || '') + '</div>' +
    '</div>', { time: false })
  setQuick([
    { label: '是', value: '是', kind: 'primary', key: '1' },
    { label: '否', value: '否', key: '2' },
    { label: '不清楚', value: '不清楚', key: '3' },
    { label: '撤回', value: '撤回', kind: 'ghost' }
  ])
}

/** 真·AI 解释？规则兜底时 explanation 就是状态 dump（以「状态:」开头），那种不算 */
function realExplain() {
  const t = (resultData && resultData.explanation) || ''
  const s = String(t).trim()
  return !!s && !s.startsWith('状态:') && s.length > 30
}

/**
 * 「需要留意」只给病人看人话：
 * 插件里 contraindications 混着一堆内部说明（【系统闸门】/【症状筛选组】…不参与推理…），
 * 那些是给 AI 和医生看的，病人看不懂 —— 这里只留短句，内部话术一律丢掉。
 */
const CONTRA_INTERNAL = /⇒|→|【|「|」|系统|筛选|粗筛|推理|维度|分组|本组|本系统|子症状|十问歌|不参与|未归入/
function cleanContra(list) {
  return (list || [])
    .map(c => (typeof c === 'string' ? c : (c && (c.title || c.name)) || ''))
    .map(s => String(s).trim())
    .filter(s => s && s.length <= 22 && !CONTRA_INTERNAL.test(s))
}

/** 把解释排成聊天里的正文：行内小标题加粗，其它照原样，不再套边框 */
function formatExplain(text) {
  return String(text || '')
    .split(/\n+/)
    .map(line => {
      const t = line.trim()
      if (!t) return ''
      const isHead = /^[一二三四五六七八九十\d]+[、.．]/.test(t) ||
        /[：:]$/.test(t) ||
        /^(小结|结论|说明|建议|注意|方义|主证|病机|辨证|分析|综上)/.test(t)
      return '<div class="ri-line' + (isHead ? ' ri-line-head' : '') + '">' + esc(t) + '</div>'
    })
    .join('')
}

function condHtml(c) {
  return '<span class="cond-chip' + (c.satisfied ? ' ok' : '') + '">' +
    (c.negated ? '非·' : '') + esc(c.title || c.name) + '</span>'
}

/** 结论做成聊天里的一段：方剂 + 需要留意 + 依据 + 解释，全部无框、字号和聊天一致 */
function resultCardHtml() {
  const fs = (resultData && resultData.formulas) || []
  const cs = cleanContra(resultData && resultData.contraindications)
  const targets = (chainData && chainData.targets) || []
  const yes = stateLines.filter(s => s.yes).length
  const no = stateLines.length - yes
  return '<div class="result-inline">' +
    '<div class="ri-head">' +
    '<span class="ri-title">辨证结论</span>' +
    '<span class="tiny dim">是 ' + yes + ' · 否 ' + no + '</span>' +
    '</div>' +
    (fs.length
      ? '<div class="row-wrap">' + fs.map(f => '<span class="seal-chip" title="' + esc(f.name) + '">' + esc(f.title) +
        (f.soleCandidate ? '<span class="tiny dim"> · 唯一候选</span>' : '') + '</span>').join('') + '</div>'
      : '<div class="small muted">没有收敛到具体方剂</div>') +
    (cs.length
      ? '<div class="ri-block"><div class="ri-label">需要留意</div><ul class="ri-list">' +
        cs.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>'
      : '') +
    (realExplain()
      ? '<div class="ri-block"><div class="ri-label">解释</div><div class="ri-explain">' + formatExplain(resultData.explanation) + '</div></div>'
      : '<div class="ri-note">这次没有 AI 解释：' +
        (hasLLM
          ? '大模型调用失败（网络 / Key 失效 / 超时）。到 <a href="/settings">设置</a> 点「测试连接」看看能不能通。'
          : '还没配置 Key。到 <a href="/settings">设置</a> 填一个就能连 AI 解释。') +
        '下面的「依据」是规则推出来的，照样可用。</div>') +
    (targets.length
      ? '<details class="ri-raw"><summary>依据 · 命中的推理路径（' + targets.length + ' 条）</summary><div class="ri-body">' +
        targets.map(t => esc(t.title) + '（' + (t.kind === 'formula' ? '方剂' : '证候') + ' · 第 ' + (t.pathIndex + 1) + '/' + t.pathTotal + ' 条路径）\n' +
          '　' + (t.path || []).map(c => (c.negated ? '非' : '') + (c.title || c.name) + (c.satisfied ? ' ✓' : '')).join(' · ')).join('\n\n') +
        '</div></details>'
      : '') +
    '</div>'
}

async function showResult(result) {
  finished = true
  pendingQ = null
  resultData = result || {}
  setQuick([
    { label: '这个结论什么意思？', value: '这个结论是什么意思？', kind: 'primary' },
    { label: '重开一次', value: '__restart', kind: 'ghost' }
  ])
  const node = addMsg('bot', resultCardHtml(), { time: true })
  // 依据（触发链条）是异步取的，拿到后把这张卡重画一遍，不然「依据」那段会缺
  try {
    const r = await api.chain(sid)
    chainData = r.chain || null
  } catch (_) { chainData = null }
  const bubble = node.querySelector('.msg-bubble')
  if (bubble) bubble.innerHTML = resultCardHtml()
  scrollBottom()
}

// ============================================================
// 发送
// ============================================================
async function send(text) {
  const t = String(text || '').trim()
  if (!t || busy) return
  if (t === '__restart') { restart(); return }
  if (!sid) { toast('会话还没准备好，稍等一下', 'warn'); return }

  addMsg('me', esc(t))
  $text.value = ''
  autoGrow()
  busy = true
  setQuick([])
  $send.disabled = true
  const typing = addTyping()

  try {
    if (finished) {
      const r = await api.consultChat(sid, t)
      swapBubble(typing, esc(r.reply || '（这次没听清，再说一遍？）'))
    } else {
      const r = await api.consultInput(sid, t)
      if (r.error) { swapBubble(typing, esc(r.error)); }
      else {
        if (r.undone) addMsg('sys', '已撤回上一步')
        if (r.note) addMsg('sys', esc(r.note))
        if (r.state) stateLines = r.state
        const v = r.view || {}
        if (v.finished) {
          swapBubble(typing, '')
          if (typing && typing.remove) typing.remove()
          await showResult(r.result || {})
        } else if (v.question) {
          const q = v.question
          const kindTag = q.isGroup ? '部位 / 大类粗筛' : q.isSystem ? (q.systemTitle || '整体方向') : '具体症状'
          const cand = q.candidates ? ' · 还剩 ' + q.candidates + ' 条候选' : ''
          swapBubble(typing, '<div class="q-card">' +
            '<div class="q-tag">' + esc(kindTag) + esc(cand) + '</div>' +
            '<div class="q-phrase">' + esc(q.phrase || q.title || '') + '</div>' +
            '</div>')
          pendingQ = q
          setQuick([
            { label: '是', value: '是', kind: 'primary', key: '1' },
            { label: '否', value: '否', key: '2' },
            { label: '不清楚', value: '不清楚', key: '3' },
            { label: '撤回', value: '撤回', kind: 'ghost' }
          ])
        } else {
          swapBubble(typing, '')
          if (typing && typing.remove) typing.remove()
          setQuick([])
        }
      }
    }
  } catch (e) {
    typing.remove()
    addMsg('bot', '出错了：' + esc(e.message))
  } finally {
    busy = false
    $send.disabled = false
    $text.focus()
  }
}

// ============================================================
// 记录 / 统计
// ============================================================
function renderRecords() {
  const host = $('#record-grid')
  if (!user) {
    host.innerHTML = '<div class="small muted">登录后，每次问诊的结论都会存进你的档案。</div>' +
      '<a class="btn btn-sm btn-primary" href="/login?next=/consult" style="margin-top:10px">去登录</a>'
    return
  }
  if (!myHistory.length) {
    host.innerHTML = '<div class="small muted">还没有记录。做完一次问诊就会出现在这里。</div>'
    return
  }
  host.innerHTML = myHistory.map(h =>
    '<button class="record-card" data-id="' + esc(h.id) + '">' +
    '<div class="rc-title">' + esc(h.summary || '（没有结论）') + '</div>' +
    '<div class="rc-sub">' + esc(timeAgo(h.createdAt)) +
    (h.inputText ? ' · 起手描述：' + esc(String(h.inputText).slice(0, 24)) : '') +
    ((h.contraindications || []).length ? ' · 留意 ' + h.contraindications.length + ' 条' : '') +
    '</div></button>').join('')
  host.querySelectorAll('.record-card').forEach(b => b.addEventListener('click', () => toggleRecord(b)))
}

function renderStats() {
  const count = new Map()
  for (const h of myHistory) {
    for (const f of h.formulas || []) {
      const k = (f && (f.title || f.name)) || ''
      if (k) count.set(k, (count.get(k) || 0) + 1)
    }
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  const max = top.length ? top[0][1] : 1
  const totalConsults = myHistory.length
  const withFormula = myHistory.filter(h => (h.formulas || []).length).length
  $('#stat-grid').innerHTML =
    '<div class="stat-cell"><div class="sc-n">' + totalConsults + '</div><div class="sc-l">累计问诊</div></div>' +
    '<div class="stat-cell"><div class="sc-n">' + withFormula + '</div><div class="sc-l">出过方剂结论</div></div>' +
    '<div class="stat-cell"><div class="sc-n">' + count.size + '</div><div class="sc-l">涉及方剂种数</div></div>'
  $('#rank-list').innerHTML = top.length
    ? top.map(([name, n], i) =>
      '<li class="rank-item">' +
      '<span class="rank-no' + (i < 3 ? ' top' : '') + '">' + (i + 1) + '</span>' +
      '<span class="rank-name">' + esc(name) + '</span>' +
      '<span class="rank-bar"><i style="width:' + Math.round(n / max * 100) + '%"></i></span>' +
      '<span class="rank-n">' + n + '</span></li>').join('')
    : '<li class="small muted" style="list-style:none">还没有数据。做完几次问诊再来。</li>'
}

async function loadHistory(showToast) {
  if (!user) return
  try {
    const r = await api.history()
    myHistory = r.items || []
  } catch (_) { myHistory = [] }
  if (currentView === 'records') renderRecords()
  if (currentView === 'stats') renderStats()
  if (showToast) toast('已刷新', 'ok')
}

/** 点一条记录 → 直接在这条下面展开（不开弹窗），再点一次收起 */
async function toggleRecord(btn) {
  const next = btn.nextElementSibling
  if (next && next.classList && next.classList.contains('record-detail')) {
    next.remove()
    btn.classList.remove('open')
    return
  }
  btn.parentElement.querySelectorAll('.record-detail').forEach(d => d.remove())
  btn.parentElement.querySelectorAll('.record-card.open').forEach(b => b.classList.remove('open'))
  btn.classList.add('open')
  try {
    const { item } = await api.historyDetail(btn.dataset.id)
    const names = (item.formulas || []).map(f => f.title).join('、')
    const cs = cleanContra(item.contraindications)
    const exp = String(item.explanation || '').trim()
    const hasRealExp = !!exp && !exp.startsWith('状态:') && exp.length > 30
    const box = document.createElement('div')
    box.className = 'record-detail'
    box.innerHTML =
      '<div class="tiny dim">' + esc(timeAgo(item.createdAt)) +
      (item.inputText ? ' · 起手描述：' + esc(item.inputText) : '') + '</div>' +
      '<div><span class="seal-chip">' + esc(names || '未收敛到具体方剂') + '</span></div>' +
      (cs.length
        ? '<div class="ri-block"><div class="ri-label">需要留意</div><ul class="ri-list">' +
          cs.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul></div>'
        : '') +
      (hasRealExp ? '<div class="ri-explain">' + formatExplain(exp) + '</div>' : '')
    btn.after(box)
  } catch (e) {
    btn.classList.remove('open')
    toast(e.message, 'err')
  }
}

async function loadChain() {
  if (!sid) return
  try {
    const r = await api.chain(sid)
    chainData = r.chain || null
  } catch (_) { chainData = null }
}

// ============================================================
// 启动 / 重开
// ============================================================
async function boot() {
  try {
    const d = await api.consultNew()
    sid = d.id
    hasLLM = !!d.hasLLM
    paintLLMBadge()
    addMsg('sys', '开始新的问诊' + (hasLLM ? ' · AI 解释已开' : ' · 纯规则辨证（没配 Key）'))
    addMsg('bot', esc(d.intro || '你好，我在。说说哪里不舒服，或者直接按 1 / 2 / 3 答我的问题。'))
    if (d.question) askQuestion(d.question)
  } catch (e) {
    addMsg('bot', '启动失败：' + esc(e.message))
  }
  loadHistory()
}

/** 把 AI 状态直接印在提示条上，省得猜「AI 到底有没有开」 */
function paintLLMBadge() {
  const host = document.getElementById('llm-state')
  if (!host) return
  host.innerHTML = hasLLM
    ? 'AI 解释：<b style="color:#5c9c72">已开</b>'
    : 'AI 解释：<b>未配置</b> · <a href="/settings">去设置 Key</a>'
}

async function restart() {
  if (!sid) return
  try {
    const r = await api.consultRestart(sid)
    finished = false
    pendingQ = null
    resultData = null
    chainData = null
    stateLines = []
    $scroll.innerHTML = ''
    addMsg('sys', '已重开一次')
    addMsg('bot', '好，从头再来。说说哪里不舒服？')
    if (r.question) askQuestion(r.question)
    else setQuick([])
  } catch (e) { toast(e.message, 'err') }
}

// ============================================================
// 键盘：Enter 发送 / Shift+Enter 换行 / 1-3 直接答 / Ctrl+R 重开
// ============================================================
function autoGrow() {
  $text.style.height = 'auto'
  $text.style.height = Math.min(140, Math.max(38, $text.scrollHeight)) + 'px'
}

$text.addEventListener('input', autoGrow)
$text.addEventListener('keydown', e => {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    send($text.value)
    return
  }
  // 光标就在输入框里，但框是空的：1 / 2 / 3 直接当回答（不用先点按钮，也不用再点发送）
  if (pendingQ && !finished && $text.value.trim() === '' && (e.key === '1' || e.key === '2' || e.key === '3')) {
    e.preventDefault()
    send(e.key === '1' ? '是' : e.key === '2' ? '否' : '不清楚')
  }
})
$send.addEventListener('click', () => send($text.value))
document.getElementById('btn-records-refresh').addEventListener('click', () => loadHistory(true))

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') { e.preventDefault(); restart(); toast('已重开一次', 'ok') }
    return
  }
  const tag = ((e.target && e.target.tagName) || '').toLowerCase()
  const typing = tag === 'input' || tag === 'textarea'
  if (typing) return
  if (e.key === '1') { e.preventDefault(); pendingQ ? send('是') : setView('chat') }
  else if (e.key === '2') { e.preventDefault(); pendingQ ? send('否') : setView('records') }
  else if (e.key === '3') { e.preventDefault(); pendingQ ? send('不清楚') : setView('stats') }
})

boot()
