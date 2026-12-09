// platform/public/js/consult.js
// ============================================================
// 平台自己的问诊页：聊天 + 右侧 AI 解释 / 依据 / 历史 / 排行，全在同一页
//   · 不再 iframe 套旧的 /consult-app，主题、字号、按钮全和平台一套
//   · 聊天照着微信的聊法做：自己说的话在右、对方在左、有头像和时间，
//     反问以「气泡 + 快捷答」出现，直接打字也行（是 / 否 / 不清楚 / 描述症状）
//   · 右侧栏照着大页面排版：页头（标题 + 阶段 + 状态）、结论、AI 解释、
//     依据、历史、方剂榜，一列卡片从上往下读
// ============================================================
import { api } from './api.js'
import { bootShell, esc, timeAgo, toast, modal, $ } from './shell.js'

const shell = await bootShell('consult')
const user = shell.user

const $scroll = $('#chat-scroll')
const $quick = $('#chat-quick')
const $text = $('#chat-text')
const $send = $('#btn-send')
const $aside = $('#aside')
const $stage = $('#stage-badge')
const $llm = $('#llm-badge')

// ---------- 会话状态 ----------
let sid = null
let finished = false
let busy = false
let pendingQ = null
let stateLines = []        // [{yes:boolean, title}]
let resultData = null
let chainData = null
let myHistory = []

// ============================================================
// 聊天区渲染
// ============================================================
function scrollBottom() { $scroll.scrollTop = $scroll.scrollHeight }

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

/** role: me（自己说的话，右侧）/ bot（引擎与 AI，左侧）/ sys（中间的系统提示） */
function addMsg(role, html, opts = {}) {
  const wrap = document.createElement('div')
  wrap.className = 'msg msg-' + role
  if (role === 'sys') {
    wrap.innerHTML = `<div class="msg-sys">${html}</div>`
  } else {
    wrap.innerHTML = avatarHtml(role) +
      `<div class="msg-body">` +
      `<div class="msg-bubble">${html}</div>` +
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
    b.textContent = it.label
    b.addEventListener('click', () => send(it.value))
    $quick.appendChild(b)
  }
}

// ============================================================
// 反问 / 结论
// ============================================================
function updateStage() {
  if (!sid) { $stage.textContent = '准备中'; return }
  if (finished) { $stage.textContent = '已出结论'; return }
  const n = pendingQ && pendingQ.candidates
  $stage.textContent = n ? '追问中 · 还剩 ' + n + ' 条' : '追问中'
}

function askQuestion(q) {
  pendingQ = q
  if (!q) { setQuick([]); updateStage(); return }
  const kindTag = q.isGroup ? '部位 / 大类粗筛' : q.isSystem ? (q.systemTitle || '整体方向') : '具体症状'
  const cand = q.candidates ? ' · 还剩 ' + q.candidates + ' 条候选' : ''
  addMsg('bot',
    '<div class="q-card">' +
    '<div class="q-tag">' + esc(kindTag) + esc(cand) + '</div>' +
    '<div class="q-phrase">' + esc(q.phrase || q.title || '') + '</div>' +
    '</div>',
    { time: false })
  setQuick([
    { label: '是', value: '是', kind: 'primary' },
    { label: '否', value: '否' },
    { label: '不清楚', value: '不清楚' },
    { label: '撤回', value: '撤回', kind: 'ghost' }
  ])
  updateStage()
}

function showResult(result, state) {
  finished = true
  pendingQ = null
  setQuick([
    { label: '这个结论什么意思？', value: '这个结论是什么意思？', kind: 'primary' },
    { label: '重开一次', value: '__restart', kind: 'ghost' }
  ])
  const names = ((result && result.formulas) || []).map(f => f.title)
  addMsg('bot',
    '<div class="q-card">' +
    '<div class="q-tag">辨证完成</div>' +
    '<div class="q-phrase">' + (names.length ? '最贴近的方剂：' + esc(names.join('、')) : '没有收敛到具体方剂') + '</div>' +
    '<div class="q-hint">右侧是完整解释、逐条依据和历史记录；还可以继续在这里追问。</div>' +
    '</div>')
  resultData = result || {}
  if (state) stateLines = state
  updateStage()
  renderAside()
  loadChain()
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
      typing.remove()
      addMsg('bot', esc(r.reply || '（这次没听清，再说一遍？）'))
    } else {
      const r = await api.consultInput(sid, t)
      typing.remove()
      if (r.error) addMsg('bot', esc(r.error))
      if (r.undone) addMsg('sys', '已撤回上一步')
      if (r.note) addMsg('sys', esc(r.note))
      if (r.state) { stateLines = r.state; renderAside() }
      const v = r.view || {}
      if (v.finished) showResult(r.result || {}, r.state)
      else if (v.question) askQuestion(v.question)
      else { setQuick([]); updateStage() }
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
// 右侧栏（结论 / AI 解释 / 依据 / 历史 / 方剂榜）
// ============================================================
function formulasHtml(result) {
  const fs = (result && result.formulas) || []
  if (!fs.length) return '<div class="small muted">这次没有收敛到具体方剂，可以把症状说得更具体一点再试。</div>'
  return '<div class="row-wrap">' + fs.map(f =>
    '<span class="seal-chip" title="' + esc(f.name) + '">' + esc(f.title) +
    (f.soleCandidate ? '<span class="tiny dim"> · 唯一候选</span>' : '') + '</span>'
  ).join('') + '</div>'
}

function contraHtml(result) {
  const cs = (result && result.contraindications) || []
  if (!cs.length) return ''
  return '<div class="aside-block">' +
    '<div class="aside-label">需要留意</div>' +
    '<ul class="mini-list">' + cs.map(c => '<li>' + esc(typeof c === 'string' ? c : (c.title || c.name || '')) + '</li>').join('') + '</ul>' +
    '</div>'
}

function chainHtml() {
  if (!chainData) return ''
  const targets = chainData.targets || []
  if (!targets.length) return '<div class="aside-block"><div class="aside-label">依据</div><div class="small muted">这次是直接命中的症状，没有展开路径。</div></div>'
  return '<div class="aside-block">' +
    '<div class="aside-label">依据 · 命中的推理路径</div>' +
    targets.map(t => '<div class="chain-item">' +
      '<div class="chain-head">' +
      '<span class="chain-title">' + esc(t.title) + '</span>' +
      '<span class="tiny dim">' + (t.kind === 'formula' ? '方剂' : '证候') + ' · 第 ' + (t.pathIndex + 1) + '/' + t.pathTotal + ' 条路径</span>' +
      '</div>' +
      '<div class="row-wrap chain-conds">' +
      (t.path || []).map(c => '<span class="cond-chip' + (c.satisfied ? ' ok' : '') + '">' +
        (c.negated ? '非·' : '') + esc(c.title || c.name) + '</span>').join('') +
      '</div>' +
      '</div>').join('') +
    '</div>'
}

function stateHtml() {
  if (!stateLines || !stateLines.length) return ''
  const yes = stateLines.filter(s => s.yes)
  const no = stateLines.filter(s => !s.yes)
  const li = arr => arr.slice(0, 40).map(s => '<li>' + esc(s.title) + '</li>').join('')
  return '<div class="aside-block">' +
    '<div class="aside-label">本次判定 · 是 ' + yes.length + ' 条 / 否 ' + no.length + ' 条</div>' +
    '<details class="aside-details"><summary>展开看明细</summary>' +
    (yes.length ? '<div class="tiny dim" style="margin-top:6px">确认成立</div><ul class="mini-list ok">' + li(yes) + '</ul>' : '') +
    (no.length ? '<div class="tiny dim" style="margin-top:6px">确认排除</div><ul class="mini-list no">' + li(no) + '</ul>' : '') +
    '</details></div>'
}

function historyHtml() {
  if (!user) {
    return '<div class="card">' +
      '<div class="spread" style="margin-bottom:8px"><h3>历史记录</h3></div>' +
      '<div class="small muted">登录后，每次问诊的结论都会存进你的档案。</div>' +
      '<a class="btn btn-sm btn-primary" href="/login?next=/consult" style="margin-top:10px">去登录</a>' +
      '</div>'
  }
  return '<div class="card">' +
    '<div class="spread" style="margin-bottom:8px">' +
    '<h3>历史记录</h3>' +
    '<button class="btn btn-sm btn-ghost" id="btn-history-refresh">刷新</button>' +
    '</div>' +
    (myHistory.length
      ? '<div class="history-list">' + myHistory.map(h =>
        '<button class="history-item" data-id="' + esc(h.id) + '">' +
        '<div class="history-main">' +
        '<div class="history-title">' + esc(h.summary || '（没有结论）') + '</div>' +
        '<div class="tiny dim">' + esc(timeAgo(h.createdAt)) +
        (h.inputText ? ' · ' + esc(String(h.inputText).slice(0, 18)) : '') + '</div>' +
        '</div></button>').join('') + '</div>'
      : '<div class="small muted">还没有记录。做完一次问诊就会出现在这里。</div>') +
    '</div>'
}

function rankHtml() {
  const count = new Map()
  for (const h of myHistory) {
    for (const f of h.formulas || []) {
      const k = (f && (f.title || f.name)) || ''
      if (k) count.set(k, (count.get(k) || 0) + 1)
    }
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  const max = top.length ? top[0][1] : 1
  return '<div class="card">' +
    '<div class="spread" style="margin-bottom:10px">' +
    '<h3>我的方剂榜</h3><span class="tiny dim">按历史结论统计</span>' +
    '</div>' +
    (top.length
      ? '<ol class="rank-list">' + top.map(([name, n], i) =>
        '<li class="rank-item">' +
        '<span class="rank-no' + (i < 3 ? ' top' : '') + '">' + (i + 1) + '</span>' +
        '<span class="rank-name">' + esc(name) + '</span>' +
        '<span class="rank-bar"><i style="width:' + Math.round(n / max * 100) + '%"></i></span>' +
        '<span class="rank-n">' + n + '</span>' +
        '</li>').join('') + '</ol>'
      : '<div class="small muted">攒够几次问诊，这里就会排出你最常被辨证到的方剂。</div>') +
    '</div>'
}

function tipHtml() {
  return '<div class="card card-tip">' +
    '<h3 style="margin-bottom:8px">怎么答更快收敛</h3>' +
    '<div class="small muted" style="line-height:1.9">' +
    '· 一次把知道的都说了：怕冷 / 发热、出汗、大小便、口渴、睡眠<br>' +
    '· 反问时只答<b>是 / 否 / 不清楚</b>，不确定就选不清楚，别猜<br>' +
    '· 说错了直接说「撤回」，回到上一步<br>' +
    '· 结论只是条文规则推出来的参考，<b>不能代替执业医师</b>' +
    '</div></div>'
}

function renderAside() {
  const hasResult = !!resultData
  $aside.innerHTML =
    '<div class="card">' +
    '<div class="spread" style="margin-bottom:10px">' +
    '<h3>辨证结论</h3><span class="tiny dim">' + (hasResult ? '本次' : '待出结果') + '</span>' +
    '</div>' +
    (hasResult ? formulasHtml(resultData) + contraHtml(resultData) : '<div class="small muted">还在追问中。左边回答完就是结论。</div>') +
    (hasResult ? stateHtml() : '') +
    (hasResult ? chainHtml() : '') +
    '</div>' +

    '<div class="card">' +
    '<div class="spread" style="margin-bottom:10px"><h3>AI 解释</h3><a class="tiny dim" href="/settings">改 Key</a></div>' +
    '<div class="tiny dim" style="margin-bottom:8px">' + (shell.llm && shell.llm.source === 'user'
      ? '正在用你自己的 Key <span class="mono">' + esc(shell.llm.keyMask || '') + '</span>'
      : shell.llm && shell.llm.source === 'server'
        ? '正在用服务器默认 Key'
        : '还没配 Key：结论照出，但没有 AI 解释') + '</div>' +
    (hasResult && resultData.explanation
      ? '<div class="explain-box">' + esc(resultData.explanation) + '</div>'
      : '<div class="small muted">出结论后，这里会有一段给病人看的解释。</div>') +
    '</div>' +

    historyHtml() + rankHtml() + tipHtml()

  const rf = document.getElementById('btn-history-refresh')
  if (rf) rf.addEventListener('click', () => loadHistory(true))
  $aside.querySelectorAll('.history-item').forEach(btn => {
    btn.addEventListener('click', () => openHistory(btn.dataset.id))
  })
}

async function loadChain() {
  if (!sid) return
  try {
    const r = await api.chain(sid)
    chainData = r.chain || null
  } catch (_) { chainData = null }
  renderAside()
}

async function loadHistory(showToast) {
  if (!user) { renderAside(); return }
  try {
    const r = await api.history()
    myHistory = r.items || []
  } catch (_) { myHistory = [] }
  renderAside()
  if (showToast) toast('历史已刷新', 'ok')
}

async function openHistory(id) {
  try {
    const { item } = await api.historyDetail(id)
    const names = (item.formulas || []).map(f => f.title).join('、')
    modal({
      title: '这次问诊的结论',
      body: '<div class="stack">' +
        '<div class="tiny dim">' + esc(timeAgo(item.createdAt)) +
        (item.inputText ? ' · 起手描述：' + esc(item.inputText) : '') + '</div>' +
        '<div><span class="seal-chip">' + esc(names || '未收敛到具体方剂') + '</span></div>' +
        (((item.contraindications || []).length)
          ? '<div><div class="tiny dim" style="margin-bottom:4px">需要留意</div><div class="row-wrap">' +
            item.contraindications.map(c => '<span class="cond-chip">' + esc(typeof c === 'string' ? c : (c.title || c.name || '')) + '</span>').join('') +
            '</div></div>'
          : '') +
        (item.explanation ? '<div class="explain-box">' + esc(item.explanation) + '</div>' : '') +
        '</div>',
      buttons: [{ label: '关闭', kind: 'primary', onClick: close => close() }]
    })
  } catch (e) { toast(e.message, 'err') }
}

// ============================================================
// 启动 / 重开
// ============================================================
function addExamples() {
  const wrap = document.createElement('div')
  wrap.className = 'msg msg-bot'
  wrap.innerHTML = '<div class="msg-av msg-av-bot">辨</div>' +
    '<div class="msg-body"><div class="msg-bubble msg-bubble-plain">' +
    '<div class="tiny dim" style="margin-bottom:8px">不知道怎么说？点一个试试：</div>' +
    '<div class="row-wrap">' +
    ['发热、怕冷、不出汗、全身酸痛', '头晕、口苦、两胁胀、没胃口', '拉肚子、肚子隐隐作痛、手脚凉', '心烦、睡不着、口干想喝凉的']
      .map(t => '<button class="chip chip-ghost" data-ex="' + esc(t) + '">' + esc(t) + '</button>').join('') +
    '</div></div></div>'
  $scroll.appendChild(wrap)
  wrap.querySelectorAll('[data-ex]').forEach(b => b.addEventListener('click', () => {
    $text.value = b.dataset.ex
    autoGrow()
    $text.focus()
  }))
  scrollBottom()
}

async function boot() {
  try {
    const d = await api.consultNew()
    sid = d.id
    $llm.textContent = d.hasLLM ? 'AI 解释已开' : '纯规则辨证'
    $llm.className = 'badge ' + (d.hasLLM ? 'badge-ok' : 'badge-soft')
    addMsg('sys', '开始新的问诊')
    addMsg('bot', esc(d.intro || '你好，我在。用口语说说不舒服的地方就行，一次多说几条更容易收敛。'))
    addExamples()
    if (d.question) askQuestion(d.question)
    updateStage()
  } catch (e) {
    addMsg('bot', '启动失败：' + esc(e.message))
  }
  renderAside()
  loadHistory()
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
    addExamples()
    if (r.question) askQuestion(r.question)
    else setQuick([])
    updateStage()
    renderAside()
  } catch (e) { toast(e.message, 'err') }
}

// ============================================================
// 输入框：Enter 发送 / Shift+Enter 换行 / 自动长高
// ============================================================
function autoGrow() {
  $text.style.height = 'auto'
  $text.style.height = Math.min(140, Math.max(38, $text.scrollHeight)) + 'px'
}

$text.addEventListener('input', autoGrow)
$text.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send($text.value)
  }
})
$send.addEventListener('click', () => send($text.value))
$('#btn-restart').addEventListener('click', () => restart())

boot()
