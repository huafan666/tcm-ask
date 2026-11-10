'use strict'
// ============================================================
// dev/public/js/mech.js
// 因果事件画布（管理员）
//
// 这张图刻意和 plugins/ 的 needs 图完全分开：
//
//   needs 图      ：证据 ⇒ 结论，是「诊断索引」，为了少问问题
//   这张图        ：因 ⇒ 果，是「机制网」，为了说清为什么会这样
//
// 所以这里的每一个节点都是**事件**，不是症状也不是方剂。症状是事件的
// 一次观测（打「观」标），药是作用在事件上的算子（打「药」标）。
// 既观测不到、也没有药作用在其上的节点（黑箱）照样能画，但会在左边的
// 体检里被点名——因为那种节点无法被任何病例推翻。
//
// 数据落在 data/mechanism/graph.json，纯 JSON，进 git。
// ============================================================

const SVGNS = 'http://www.w3.org/2000/svg'
const NODE_W = 168
const NODE_H = 54

// 推演引擎（纯函数，见 mech-sim.js）
import { STATUS, STATUS_LABEL, simulate, analyze } from './mech-sim.js'

// ---------- 节点类型 ----------
const KINDS = [
  { id: 'event', label: '事件', hint: '机制层的一个环节，多数不可观测' },
  { id: 'factor', label: '起因', hint: '起始条件：六淫、体质、情志、误治…' },
  { id: 'formula', label: '方', hint: '一组药合起来的干预' },
  { id: 'drug', label: '药', hint: '单味药，作用在某个事件上' }
]
const KIND_LABEL = {}
for (const k of KINDS) KIND_LABEL[k.id] = k.label

// ---------- 边的逻辑（多逻辑的核心）----------
// 「必然」和「可能」的区别，决定了这张网到底能不能当诊断用：
//   必然边是排除器 —— 果不出现，因就可以划掉
//   可能边只能是削弱 —— 果不出现，什么也说明不了
// 一条链如果全是「可能」，它什么都能解释，也就什么都没说。
const LOGICS = [
  {
    id: 'necessary', label: '必然', color: '#5eead4', dash: '', arrow: 'mk-necessary',
    hint: '因成立，此果一定出现。果不出现 → 可反过来排除这个因'
  },
  {
    id: 'possible', label: '可能', color: '#93a4b8', dash: '6 4', arrow: 'mk-possible',
    hint: '因成立，此果可出现也可不出现。果不出现，不能反推'
  },
  {
    id: 'promote', label: '助推', color: '#fbbf24', dash: '2 4', arrow: 'mk-promote',
    hint: '让此果更重、更难退'
  },
  {
    id: 'inhibit', label: '抑制', color: '#f87171', dash: '7 3 2 3', arrow: 'mk-inhibit',
    hint: '压制此果。用来解释「该出现的却没出现」'
  },
  {
    id: 'treat', label: '干预', color: '#34d399', dash: '9 4', arrow: 'mk-treat', start: 'mk-treat-start',
    hint: '药作用于此节点，把它推回常态'
  }
]
const LOGIC_BY_ID = {}
for (const l of LOGICS) LOGIC_BY_ID[l.id] = l

// ---------- DOM ----------
function $(id) { return document.getElementById(id) }

const svg = $('mech-canvas')
const root = $('mech-root')
const layerEdges = $('layer-edges')
const layerNodes = $('layer-nodes')
const layerOverlay = $('layer-overlay')
const modalHost = $('modal-host')
const modal = $('modal')
const toastHost = $('toast-host')
const tabNode = $('mech-tab-node')
const tabEdge = $('mech-tab-edge')
const tabSim = $('mech-tab-sim')
const tabLegend = $('mech-tab-legend')

// ---------- 状态 ----------
const S = {
  nodes: [],
  edges: [],
  view: { k: 1, x: 0, y: 0 },
  name: '',
  note: '',
  sel: null,                      // { t:'node'|'edge', id }
  dirty: false,
  opts: { edges: true, state: true, path: true, guard: true },
  filters: { text: '', kinds: new Set(), flags: new Set() },
  refs: { symptoms: [], summaries: [], formulas: [] },
  file: '',
  updatedBy: '',
  examples: [],
  drag: null,                     // { id, dx, dy }
  link: null,                     // { from, x1, y1, x2, y2, mode }
  pan: null,                      // { x, y, vx, vy }
  spot: null,                     // 双击处的世界坐标
  // ---- 推演 ----
  sim: null,                      // analyze() 的结果；null = 没在推演
  simCfg: {
    inject: [],                   // [{ id, state }]  假设
    observe: {},                  // id -> 'abnormal'|'normal'|'unknown'
    drugs: new Set()              // 已勾选的方 / 药
  },
  scenarios: [],                  // 状态快照：[{ id, name, inject, observe, drugs }]
  activeScn: ''                   // 当前套用的是哪个快照（只用于高亮）
}

let nodeMap = new Map()
let lastStatsKey = ''

// ---------- 工具 ----------
function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
function mk(tag, attrs) {
  const e = document.createElementNS(SVGNS, tag)
  if (attrs) for (const k of Object.keys(attrs)) {
    if (attrs[k] === undefined || attrs[k] === null) continue
    e.setAttribute(k, attrs[k])
  }
  return e
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v }
function uid(prefix) {
  let n = 1
  const used = new Set(S.nodes.map(x => x.id).concat(S.edges.map(x => x.id)))
  while (used.has(prefix + n)) n++
  return prefix + n
}
function truncate(s, n) {
  const t = String(s || '')
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}
function byId(id) { return nodeMap.get(id) || null }
function nodeTitle(id) { const n = byId(id); return n ? n.title : id }

function toast(msg, kind) {
  const d = document.createElement('div')
  d.className = 'toast' + (kind ? ' toast-' + kind : '')
  d.textContent = msg
  toastHost.appendChild(d)
  setTimeout(() => {
    d.style.opacity = '0'
    d.style.transition = 'opacity .25s'
    setTimeout(() => d.remove(), 300)
  }, kind === 'err' ? 5200 : 2400)
}

// 屏幕坐标 → 世界坐标
function toWorld(clientX, clientY) {
  const r = svg.getBoundingClientRect()
  return {
    x: (clientX - r.left - S.view.x) / S.view.k,
    y: (clientY - r.top - S.view.y) / S.view.k
  }
}
function localPoint(clientX, clientY) {
  const r = svg.getBoundingClientRect()
  return { x: clientX - r.left, y: clientY - r.top }
}

// ---------- 接口 ----------
async function apiGet(url) {
  const r = await fetch(url, { cache: 'no-store' })
  const j = await r.json()
  if (!j.ok) throw new Error(j.error || '请求失败')
  return j
}
async function apiPost(url, body) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  })
  const j = await r.json()
  if (!j.ok) throw new Error(j.error || '请求失败')
  return j
}

function adopt(g) {
  S.nodes = (g.nodes || []).map(n => Object.assign({}, n))
  S.edges = (g.edges || []).map(e => Object.assign({}, e))
  S.view = g.view && typeof g.view === 'object' ? { k: g.view.k || 1, x: g.view.x || 0, y: g.view.y || 0 } : { k: 1, x: 0, y: 0 }
  S.name = g.name || ''
  S.note = g.note || ''
  S.updatedBy = g.updatedBy || ''
  S.sel = null
  // 换了图，旧推演结果就没意义了
  S.sim = null
  S.simCfg = { inject: [], observe: {}, drugs: new Set() }
  S.scenarios = (g.scenarios || []).map(x => ({
    id: x.id, name: x.name, note: x.note || '',
    inject: (x.inject || []).map(i => ({ id: i.id, state: i.state || '' })),
    observe: Object.assign({}, x.observe || {}),
    drugs: (x.drugs || []).slice()
  }))
  S.activeScn = ''
  indexNodes()
}

function indexNodes() {
  nodeMap = new Map()
  for (const n of S.nodes) nodeMap.set(n.id, n)
}

function setDirty(v) {
  S.dirty = !!v
  const b = $('dirty-count')
  if (b) {
    b.textContent = S.dirty ? '●' : '0'
    b.classList.toggle('badge-dirty', S.dirty)
  }
  $('btn-mech-save').classList.toggle('btn-primary', true)
}

// ============================================================
// 渲染 —— 画布
// ============================================================

function nodeStyle(n) {
  if (n.observable) return { stroke: '#38bdf8', fill: 'rgba(56,189,248,.11)', dash: '' }
  if (n.intervenable) {
    return n.kind === 'drug'
      ? { stroke: '#6ee7b7', fill: 'rgba(110,231,183,.09)', dash: '' }
      : { stroke: '#34d399', fill: 'rgba(52,211,153,.11)', dash: '' }
  }
  if (n.kind === 'factor') return { stroke: '#fb923c', fill: 'rgba(251,146,60,.09)', dash: '5 4' }
  return { stroke: '#6b7f96', fill: 'rgba(148,163,184,.07)', dash: '5 4' }
}

function anchorsOf(a, b) {
  const ac = { x: a.x + NODE_W / 2, y: a.y + NODE_H / 2 }
  const bc = { x: b.x + NODE_W / 2, y: b.y + NODE_H / 2 }
  const dx = bc.x - ac.x
  const dy = bc.y - ac.y
  if (dx > 30) return { x1: a.x + NODE_W, y1: ac.y, x2: b.x, y2: bc.y, kind: 'h' }
  if (dx < -30) return { x1: a.x, y1: ac.y, x2: b.x + NODE_W, y2: bc.y, kind: 'back' }
  if (dy >= 0) return { x1: ac.x, y1: a.y + NODE_H, x2: bc.x, y2: b.y, kind: 'v' }
  return { x1: ac.x, y1: a.y, x2: bc.x, y2: b.y + NODE_H, kind: 'v' }
}

function pathOf(A) {
  const { x1, y1, x2, y2, kind } = A
  if (kind === 'h') {
    const c = clamp(Math.abs(x2 - x1) * 0.45, 50, 170)
    return `M${x1},${y1} C${x1 + c},${y1} ${x2 - c},${y2} ${x2},${y2}`
  }
  if (kind === 'back') {
    const c = clamp(Math.abs(x2 - x1) * 0.5, 70, 200)
    const bow = 76
    return `M${x1},${y1} C${x1 - c},${y1 + bow} ${x2 + c},${y2 + bow} ${x2},${y2}`
  }
  const c = clamp(Math.abs(y2 - y1) * 0.5, 40, 140)
  return `M${x1},${y1} C${x1},${y1 + c} ${x2},${y2 - c} ${x2},${y2}`
}

function viewportWorld() {
  const w = svg.clientWidth || 1200
  const h = svg.clientHeight || 800
  const k = S.view.k
  return {
    x0: (-S.view.x) / k - NODE_W,
    y0: (-S.view.y) / k - NODE_H,
    x1: (w - S.view.x) / k + NODE_W,
    y1: (h - S.view.y) / k + NODE_H
  }
}

function inView(n, vp) {
  return n.x + NODE_W >= vp.x0 && n.x <= vp.x1 && n.y + NODE_H >= vp.y0 && n.y <= vp.y1
}

/** 选中节点时，把它的上下游路径算出来，其余压暗 */
function pathKeep(id) {
  const keep = new Set([id])
  const up = new Map()
  const down = new Map()
  for (const e of S.edges) {
    if (!down.has(e.from)) down.set(e.from, [])
    down.get(e.from).push(e.to)
    if (!up.has(e.to)) up.set(e.to, [])
    up.get(e.to).push(e.from)
  }
  const walk = map => {
    const stack = [id]
    while (stack.length) {
      const cur = stack.pop()
      for (const nx of (map.get(cur) || [])) {
        if (keep.has(nx)) continue
        keep.add(nx)
        stack.push(nx)
      }
    }
  }
  walk(up)
  walk(down)
  return keep
}

function render() {
  indexNodes()

  const vp = viewportWorld()
  const highlighted = S.opts.path && S.sel && S.sel.t === 'node' ? pathKeep(S.sel.id) : null

  root.setAttribute('transform', `translate(${S.view.x},${S.view.y}) scale(${S.view.k})`)

  // ---- 连线 ----
  layerEdges.textContent = ''
  let drawnEdges = 0
  if (S.opts.edges) {
    const frag = document.createDocumentFragment()
    for (const e of S.edges) {
      const a = byId(e.from)
      const b = byId(e.to)
      if (!a || !b) continue
      if (!inView(a, vp) && !inView(b, vp)) continue
      const logic = LOGIC_BY_ID[e.logic] || LOGICS[0]
      const A = anchorsOf(a, b)
      const d = pathOf(A)
      const dim = highlighted && !(highlighted.has(e.from) && highlighted.has(e.to))

      const g = mk('g', { class: 'mech-edge-g' + (dim ? ' mech-dim' : '') })
      const hit = mk('path', { class: 'mech-edge-hit', d })
      hit.setAttribute('data-edge', e.id)
      const p = mk('path', {
        class: 'mech-edge' + (S.sel && S.sel.t === 'edge' && S.sel.id === e.id ? ' sel' : ''),
        d,
        stroke: logic.color,
        'stroke-width': e.logic === 'necessary' ? 2 : 1.6,
        'stroke-dasharray': logic.dash || '',
        'marker-end': `url(#${logic.arrow})`,
        'data-edge': e.id
      })
      if (logic.start) p.setAttribute('marker-start', `url(#${logic.start})`)
      const t = mk('title')
      t.textContent = `${nodeTitle(e.from)} → ${nodeTitle(e.to)}｜${logic.label}` +
        (e.guard ? `｜条件：${e.guard}` : '') + (e.note ? `\n${e.note}` : '')
      p.appendChild(t)
      g.appendChild(hit)
      g.appendChild(p)

      // 边上的小标签：非「必然」标逻辑名，有条件的标条件
      const lx = (A.x1 + A.x2) / 2
      const ly = (A.y1 + A.y2) / 2 - 7
      const parts = []
      if (e.logic !== 'necessary') parts.push(logic.label)
      if (S.opts.guard && e.guard) parts.push('〔' + e.guard + '〕')
      if (parts.length) {
        const lab = mk('text', { class: 'mech-edge-label' + (e.guard ? ' guard' : ''), x: lx, y: ly, 'text-anchor': 'middle' })
        lab.textContent = parts.join(' ')
        g.appendChild(lab)
      }
      frag.appendChild(g)
      drawnEdges++
    }
    layerEdges.appendChild(frag)
  }

  // ---- 节点 ----
  layerNodes.textContent = ''
  const incCount = new Map()
  for (const e of S.edges) incCount.set(e.to, (incCount.get(e.to) || 0) + 1)

  let drawnNodes = 0
  const frag = document.createDocumentFragment()
  for (const n of S.nodes) {
    if (!inView(n, vp)) continue
    const st = nodeStyle(n)
    // 在推演时，画布显示的是「推演出来的状态」，不是手工挂的那个。
    // 勾了药就看用药后（after），没勾就看现状（base）——不然后者会把药的效果盖掉。
    const simRun = S.sim ? (S.sim.after || S.sim.base) : null
    const simS = simRun ? (simRun.status[n.id] || null) : null
    const shownState = simS ? simS.state : n.state
    const abnormal = shownState !== n.states[0]
    const dim = highlighted && !highlighted.has(n.id)
    const simCls = simS
      ? (simS.status === STATUS.abnormal ? ' sim-abnormal'
        : simS.status === STATUS.possible ? ' sim-possible' : ' sim-normal')
      : ''
    const g = mk('g', {
      class: 'mech-node' +
        (S.sel && S.sel.t === 'node' && S.sel.id === n.id ? ' sel' : '') +
        (abnormal && S.opts.state ? ' abnormal' : '') +
        (!abnormal && S.opts.state ? ' normal' : '') +
        simCls +
        (dim ? ' mech-dim' : ''),
      transform: `translate(${n.x},${n.y})`,
      'data-node': n.id
    })

    g.appendChild(mk('rect', {
      class: 'node-box', x: 0, y: 0, width: NODE_W, height: NODE_H, rx: 9,
      fill: st.fill, stroke: st.stroke, 'stroke-dasharray': st.dash
    }))

    const t1 = mk('text', { class: 'node-title', x: 12, y: 19 })
    t1.textContent = truncate(n.title, 11)
    g.appendChild(t1)

    const t2 = mk('text', { class: 'node-state', x: 12, y: 38 })
    t2.textContent = S.opts.state
      ? (abnormal ? '● ' : '○ ') + shownState
      : KIND_LABEL[n.kind]
    g.appendChild(t2)

    // 推演时：左上角标轮次，左下角标「病人说是/否」
    if (simS && simS.status !== STATUS.normal && simS.round > 0) {
      g.appendChild(mk('circle', {
        class: 'sim-round-badge',
        cx: 9, cy: -6, r: 9,
        fill: simS.status === STATUS.abnormal ? '#7f1d1d' : '#4a3103',
        stroke: simS.status === STATUS.abnormal ? '#f87171' : '#fbbf24',
        'stroke-width': 1
      }))
      const rb = mk('text', {
        class: 'sim-round-text', x: 9, y: -6,
        fill: simS.status === STATUS.abnormal ? '#fecaca' : '#fde68a'
      })
      rb.textContent = String(simS.round)
      g.appendChild(rb)
    }
    const obsVal = S.sim ? S.simCfg.observe[n.id] : null
    if (obsVal && obsVal !== 'unknown') {
      g.appendChild(mk('circle', {
        class: 'sim-obs-dot',
        cx: 9, cy: NODE_H + 5, r: 4,
        fill: obsVal === 'abnormal' ? '#f87171' : '#34d399',
        stroke: '#0d1218', 'stroke-width': 1
      }))
    }

    // 角标：观 / 药
    const marks = []
    if (n.observable) marks.push('观')
    if (n.intervenable) marks.push('药')
    if (marks.length) {
      const label = marks.join('')
      const w = label.length * 12 + 8
      g.appendChild(mk('rect', {
        class: 'node-badge-bg', x: NODE_W - w - 4, y: -7, width: w, height: 15, rx: 4,
        fill: n.observable ? '#0c4a6e' : '#064e3b',
        stroke: n.observable ? '#38bdf8' : '#34d399',
        'stroke-width': 1
      }))
      const tb = mk('text', {
        class: 'node-badge', x: NODE_W - w / 2 - 4, y: 0,
        fill: n.observable ? '#7dd3fc' : '#6ee7b7'
      })
      tb.textContent = label
      g.appendChild(tb)
    }

    // 汇合逻辑：入边 > 1 才显示
    if ((incCount.get(n.id) || 0) > 1) {
      g.appendChild(mk('circle', {
        cx: -9, cy: NODE_H / 2, r: 8,
        fill: '#0f2b33', stroke: '#14b8a6', 'stroke-width': 1
      }))
      const tc = mk('text', { class: 'node-combine', x: -9, y: NODE_H / 2 })
      tc.textContent = n.combine === 'or' ? '∨' : '∧'
      g.appendChild(tc)
    }

    // 右侧连接点
    g.appendChild(mk('circle', { class: 'node-port', cx: NODE_W, cy: NODE_H / 2, r: 5, 'data-port': n.id }))

    const tt = mk('title')
    tt.textContent = n.title + (n.note ? `\n${n.note}` : '')
    g.appendChild(tt)

    frag.appendChild(g)
    drawnNodes++
  }
  layerNodes.appendChild(frag)

  // ---- 拖拽预览线 ----
  layerOverlay.textContent = ''
  if (S.link) {
    const a = byId(S.link.from)
    if (a) {
      const A = anchorsOf(a, { x: S.link.wx - NODE_W / 2, y: S.link.wy - NODE_H / 2 })
      layerOverlay.appendChild(mk('path', {
        id: 'mech-templine',
        d: `M${A.x1},${A.y1} L${S.link.wx},${S.link.wy}`,
        stroke: (LOGIC_BY_ID[S.link.mode] || LOGICS[0]).color
      }))
    }
  }

  // ---- 状态栏 ----
  $('zoom-label').textContent = Math.round(S.view.k * 100) + '%'
  $('status-zoom').textContent = `缩放 ${Math.round(S.view.k * 100)}% · 绘制 ${drawnNodes}/${S.nodes.length} 节点 · ${drawnEdges}/${S.edges.length} 边`
  $('status-sel').textContent = S.sel
    ? (S.sel.t === 'node'
      ? '选中节点：' + nodeTitle(S.sel.id)
      : '选中连线：' + nodeTitle((S.edges.find(e => e.id === S.sel.id) || {}).from) +
        ' → ' + nodeTitle((S.edges.find(e => e.id === S.sel.id) || {}).to))
    : ''
  const obsN = S.nodes.filter(n => n.observable).length
  const intN = S.nodes.filter(n => n.intervenable).length
  const statsKey = `${S.nodes.length}/${S.edges.length}/${obsN}/${intN}`
  if (statsKey !== lastStatsKey) {
    lastStatsKey = statsKey
    $('mech-stats').innerHTML =
      `<span class="pill">节点 <b>${S.nodes.length}</b></span>` +
      `<span class="pill">连线 <b>${S.edges.length}</b></span>` +
      `<span class="pill">可观测 <b>${obsN}</b></span>` +
      `<span class="pill">可干预 <b>${intN}</b></span>`
  }
}

// ============================================================
// 渲染 —— 左侧清单与体检
// ============================================================

function passesFilter(n) {
  const f = S.filters
  if (f.kinds.size && !f.kinds.has(n.kind)) return false
  if (f.flags.has('observable') && !n.observable) return false
  if (f.flags.has('intervenable') && !n.intervenable) return false
  if (f.flags.has('bare') && (n.observable || n.intervenable)) return false
  const q = f.text.trim().toLowerCase()
  if (!q) return true
  const hay = [n.title, n.kind, n.state, n.note, n.obsRef, n.drugRef]
    .concat(n.states).join(' ').toLowerCase()
  return hay.indexOf(q) !== -1
}

function renderList() {
  const list = $('mech-node-list')
  const shown = S.nodes.filter(passesFilter)
  $('mech-list-count').textContent = shown.length + '/' + S.nodes.length
  if (!shown.length) {
    list.innerHTML = '<div class="mech-empty">' + (S.nodes.length ? '没有匹配的节点' : '画布还是空的。<b>双击空白处</b>开始建第一个事件。') + '</div>'
    return
  }
  const inDeg = new Map()
  const outDeg = new Map()
  for (const e of S.edges) {
    outDeg.set(e.from, (outDeg.get(e.from) || 0) + 1)
    inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1)
  }
  const html = shown.map(n => {
    const st = nodeStyle(n)
    const dashed = st.dash ? ' dashed' : ''
    const color = st.stroke
    const counts = `${inDeg.get(n.id) || 0}←${outDeg.get(n.id) || 0}→`
    return `<div class="mech-item${S.sel && S.sel.t === 'node' && S.sel.id === n.id ? ' active' : ''}" data-node="${esc(n.id)}">
      <span class="mech-item-dot${dashed}" style="color:${color};background:${dashed ? 'transparent' : color}"></span>
      <span class="mech-item-title">${esc(n.title)}</span>
      <span class="mech-item-sub">${esc(counts)}</span>
    </div>`
  }).join('')
  list.innerHTML = html
}

/** 体检：把「这张网最容易被自己骗到的地方」算出来 */
function runChecks() {
  const inDeg = new Map()
  const outDeg = new Map()
  const incEdges = new Map()
  for (const e of S.edges) {
    outDeg.set(e.from, (outDeg.get(e.from) || 0) + 1)
    inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1)
    if (!incEdges.has(e.to)) incEdges.set(e.to, [])
    incEdges.get(e.to).push(e)
  }
  const symptoms = new Set(S.refs.symptoms.map(s => s.name))
  const out = []

  const bare = S.nodes.filter(n => !n.observable && !n.intervenable)
  out.push({
    lv: bare.length ? 'warn' : 'ok',
    label: '黑箱节点',
    n: bare.length,
    why: '既观测不到、也没有药作用在上面。这种节点无法被任何病例推翻',
    ids: bare.map(n => n.id)
  })

  const iso = S.nodes.filter(n => !inDeg.get(n.id) && !outDeg.get(n.id))
  out.push({
    lv: iso.length ? 'warn' : 'ok',
    label: '孤岛',
    n: iso.length,
    why: '一条边都没有，挂在网上但不参与任何推理',
    ids: iso.map(n => n.id)
  })

  const obsNoRef = S.nodes.filter(n => n.observable && !n.obsRef)
  out.push({
    lv: obsNoRef.length ? 'warn' : 'ok',
    label: '可观测但未挂节点',
    n: obsNoRef.length,
    why: '可观测节点要和现有症状/脉象对上，否则说不清病人身上怎么看出来',
    ids: obsNoRef.map(n => n.id)
  })

  const badRef = S.refs.symptoms.length
    ? S.nodes.filter(n => n.observable && n.obsRef && !symptoms.has(n.obsRef))
    : []
  out.push({
    lv: badRef.length ? 'bad' : 'ok',
    label: '关联节点不存在',
    n: badRef.length,
    why: '填了 obsRef，但现有症状库里没有这个节点名',
    ids: badRef.map(n => n.id)
  })

  const noNecessary = S.nodes.filter(n => {
    const inc = incEdges.get(n.id) || []
    return inc.length >= 2 && !inc.some(e => e.logic === 'necessary' || e.logic === 'treat')
  })
  out.push({
    lv: noNecessary.length ? 'warn' : 'ok',
    label: '多因汇合但无一必然',
    n: noNecessary.length,
    why: '好几个因指向它，却全是可能边——这种地方永远解释得通，也就不挑方',
    ids: noNecessary.map(n => n.id)
  })

  const drugNoTarget = S.nodes.filter(n => n.intervenable && !outDeg.get(n.id) && !(inDeg.get(n.id) >= 1 && n.kind !== 'drug'))
  out.push({
    lv: drugNoTarget.length ? 'warn' : 'ok',
    label: '干预节点没说打哪',
    n: drugNoTarget.length,
    why: '药/方没有任何出边，说明它作用在哪个事件上还没写出来',
    ids: drugNoTarget.map(n => n.id)
  })

  return out
}

function renderChecks() {
  const box = $('mech-checks')
  const rows = runChecks()
  if (!S.nodes.length) {
    box.innerHTML = '<div class="mech-empty">画布为空，体检无从谈起。</div>'
    return
  }
  box.innerHTML = rows.map(r => {
    const names = r.ids.slice(0, 3).map(id => esc(nodeTitle(id))).join('、')
    const more = r.ids.length > 3 ? ` 等 ${r.ids.length} 个` : ''
    return `<div class="mech-check lv-${r.lv}${r.n ? ' mech-check-click' : ''}"
      ${r.n ? `data-ids="${esc(r.ids.join(','))}" title="${esc(r.why)}"` : ''}>
      <b>${r.n}</b>
      <span>${esc(r.label)}${r.n ? '：' + names + more : ''}</span>
    </div>`
  }).join('')
}

// ============================================================
// 渲染 —— 右侧检视器
// ============================================================

function switchTab(name) {
  for (const b of $('mech-tabs').querySelectorAll('.tab')) {
    b.classList.toggle('active', b.dataset.tab === name)
  }
  tabNode.classList.toggle('hidden', name !== 'node')
  tabEdge.classList.toggle('hidden', name !== 'edge')
  tabSim.classList.toggle('hidden', name !== 'sim')
  tabLegend.classList.toggle('hidden', name !== 'legend')
  if (name === 'sim') renderSim()
}

function emptyHint(html) {
  return `<div class="mech-empty">${html}</div>`
}

function renderInspector() {
  if (!S.sel) {
    tabNode.innerHTML = emptyHint(
      '没有选中任何东西。<br><br>' +
      '<b>双击画布空白处</b>新建一个事件节点；<br>' +
      '从节点右侧的<b>圆点</b>拖到另一个节点，就能连出一条因果边。<br><br>' +
      '先想清楚一件事：这个环节，<b>病人身上看得出来吗</b>？看得出来就打「观」，' +
      '有药作用在它上面就打「药」。两个都打不上的节点照样能画，但左边体检会点名它。'
    )
    tabEdge.innerHTML = emptyHint('点一条连线来编辑它的逻辑。')
    return
  }

  if (S.sel.t === 'node') {
    const n = byId(S.sel.id)
    if (!n) { S.sel = null; renderInspector(); return }
    switchTab('node')
    tabNode.innerHTML = nodeForm(n)
    return
  }

  const e = S.edges.find(x => x.id === S.sel.id)
  if (!e) { S.sel = null; renderInspector(); return }
  switchTab('edge')
  tabEdge.innerHTML = edgeForm(e)
}

function nodeForm(n) {
  const inc = S.edges.filter(e => e.to === n.id)
  const outg = S.edges.filter(e => e.from === n.id)
  const kindOpts = KINDS.map(k =>
    `<option value="${k.id}"${k.id === n.kind ? ' selected' : ''}>${k.label} —— ${esc(k.hint)}</option>`).join('')
  const stateOpts = n.states.map(s =>
    `<option value="${esc(s)}"${s === n.state ? ' selected' : ''}>${esc(s)}</option>`).join('')

  const linkRows = (arr, dir) => arr.length
    ? arr.map(e => {
      const other = dir === 'in' ? e.from : e.to
      const lg = LOGIC_BY_ID[e.logic] || LOGICS[0]
      return `<div class="mf-link" data-goto="${esc(other)}">
        <span class="mf-link-logic" style="color:${lg.color}">${dir === 'in' ? lg.label + '→' : '→' + lg.label}</span>
        <span class="mf-link-name">${esc(nodeTitle(other))}</span>
        <button class="mf-del" data-del-edge="${esc(e.id)}" title="删除这条边">✕</button>
      </div>`
    }).join('')
    : '<div class="mf-mono">（无）</div>'

  return `<div class="mech-insp">
    <div class="mf">
      <div class="mf-label">名称</div>
      <input type="text" data-f="title" value="${esc(n.title)}" placeholder="例如：腠理闭塞">
    </div>

    <div class="mf">
      <div class="mf-label">类型</div>
      <select data-f="kind">${kindOpts}</select>
    </div>

    <div class="mf">
      <div class="mf-label">状态<span class="mf-hint">逗号分隔，第一个＝常态</span></div>
      <input type="text" data-f="states" value="${esc(n.states.join(', '))}" placeholder="开, 闭">
    </div>

    <div class="mf">
      <div class="mf-label">当前状态<span class="mf-hint">演示用，不影响推理</span></div>
      <select data-f="state">${stateOpts}</select>
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>可观测</span><span class="mf-mono">病人身上看得出来</span></div>
      <label class="mf-inline"><input type="checkbox" data-f="observable"${n.observable ? ' checked' : ''}> 标记成可观测节点</label>
      ${n.observable ? `
      <div class="mf-row">
        <div class="mf">
          <div class="mf-label">关联现有节点<span class="mf-hint">症状/脉象 name</span></div>
          <input type="text" data-f="obsRef" list="dl-obs" value="${esc(n.obsRef)}" placeholder="no_sweat">
        </div>
        <div class="mf" style="flex:0 0 90px">
          <div class="mf-label">问诊成本</div>
          <input type="number" data-f="cost" min="0" step="1" value="${n.cost}">
        </div>
      </div>` : ''}
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>可干预</span><span class="mf-mono">有药作用在这个事件上</span></div>
      <label class="mf-inline"><input type="checkbox" data-f="intervenable"${n.intervenable ? ' checked' : ''}> 标记成可干预节点</label>
      ${n.intervenable ? `
      <div class="mf">
        <div class="mf-label">关联药 / 方</div>
        <input type="text" data-f="drugRef" list="dl-drug" value="${esc(n.drugRef)}" placeholder="mahuang">
      </div>` : ''}
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head">
        <span>汇合逻辑</span>
        <span class="mf-mono">入边 ${inc.length} 条</span>
      </div>
      <div class="mech-logics">
        <button class="mech-logic${n.combine === 'and' ? ' on' : ''}" data-combine="and">∧ 全部满足</button>
        <button class="mech-logic${n.combine === 'or' ? ' on' : ''}" data-combine="or">∨ 任一满足</button>
      </div>
      <div class="mf-mono">${inc.length > 1
        ? '多条边指向这个节点时，按这里选的方式合并'
        : '只有一条入边时，这个选择暂时不起作用'}</div>
    </div>

    <div class="mf">
      <div class="mf-label">备注<span class="mf-hint">为什么这么连？依据是哪一条原文？</span></div>
      <textarea data-f="note" placeholder="写下这一环的生理过程，或者「原文第35条」。将来这张网要靠给人看、被人推翻。">${esc(n.note)}</textarea>
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>入边（谁导致它）</span></div>
      ${linkRows(inc, 'in')}
      <div class="mf-sec-head"><span>出边（它导致谁）</span></div>
      ${linkRows(outg, 'out')}
    </div>

    <div class="mf-btns">
      <button class="btn" data-act="focus-node">居中</button>
      <button class="btn btn-danger" data-act="del-node">删除节点</button>
    </div>
  </div>`
}

function edgeForm(e) {
  const from = byId(e.from)
  const to = byId(e.to)
  const logic = LOGIC_BY_ID[e.logic] || LOGICS[0]
  const toStates = to ? to.states : []
  const fromStates = from ? from.states : []
  const pills = LOGICS.map(l =>
    `<button class="mech-logic${l.id === e.logic ? ' on' : ''}" data-logic="${l.id}"
      title="${esc(l.hint)}">${l.label}</button>`).join('')

  const opts = (list, cur) => ['<option value="">（不指定）</option>']
    .concat(list.map(s => `<option value="${esc(s)}"${s === cur ? ' selected' : ''}>${esc(s)}</option>`))
    .join('')

  const guardNodeOpts = ['<option value="">（不用禁忌条件）</option>']
    .concat(S.nodes.map(n => `<option value="${esc(n.id)}"${n.id === e.guardNode ? ' selected' : ''}>${esc(n.title)}</option>`))
    .join('')
  const guardNode = e.guardNode ? byId(e.guardNode) : null
  const guardStateOpts = guardNode
    ? ['<option value="">（不指定）</option>']
      .concat(guardNode.states.map(s => `<option value="${esc(s)}"${s === e.guardState ? ' selected' : ''}>${esc(s)}</option>`))
      .join('')
    : '<option value="">（先选一个节点）</option>'

  return `<div class="mech-insp">
    <div class="mf">
      <div class="mf-label">这条边</div>
      <div class="mf-mono" style="font-size:13px;color:var(--text)">
        ${esc(from ? from.title : e.from)}　→　${esc(to ? to.title : e.to)}
      </div>
    </div>

    <div class="mf">
      <div class="mf-label">逻辑<span class="mf-hint">${esc(logic.hint)}</span></div>
      <div class="mech-logics">${pills}</div>
    </div>

    ${e.logic === 'treat' ? `
    <div class="mf-sec">
      <div class="mf-sec-head"><span>这是主作用还是副作用</span></div>
      <label class="mf-inline"><input type="checkbox" data-f="sideEffect"${e.sideEffect ? ' checked' : ''}>
        副作用（药把某个节点推到了不利的一侧，比如麻黄伤津）</label>
      <div class="mf-mono">副作用也是药的作用，一样生效；标出来是为了让人看见「哪味药在对冲它」。</div>
    </div>` : ''}

    <div class="mf">
      <div class="mf-label">源头处于这个状态才触发<span class="mf-hint">不填＝任意异常态都触发</span></div>
      <select data-f="fromState">${opts(fromStates, e.fromState)}</select>
    </div>

    <div class="mf">
      <div class="mf-label">把目标推到这个状态<span class="mf-hint">干预边不填＝推回常态</span></div>
      <select data-f="toState">${opts(toStates, e.toState)}</select>
    </div>

    <div class="mf">
      <div class="mf-label">条件说明<span class="mf-hint">给人看的，可留空</span></div>
      <input type="text" data-f="guard" value="${esc(e.guard)}" placeholder="例如：阳虚体质 / 津液未伤">
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>可计算的禁忌</span><span class="mf-mono">推演时真的会失效</span></div>
      <div class="mf">
        <div class="mf-label">当这个节点…</div>
        <select data-f="guardNode">${guardNodeOpts}</select>
      </div>
      <div class="mf">
        <div class="mf-label">…处于这个状态时，这条边不成立</div>
        <select data-f="guardState">${guardStateOpts}</select>
      </div>
      <div class="mf-mono">${e.logic === 'treat'
        ? '用在干预边上＝这条禁忌命中时，这味药对这个靶点无效'
        : '用在普通因果边上＝这个前提下这条因果不成立'}</div>
    </div>

    <div class="mf">
      <div class="mf-label">备注</div>
      <textarea data-f="note" placeholder="为什么是「必然」而不是「可能」？原文依据？">${esc(e.note)}</textarea>
    </div>

    <div class="mf-btns">
      <button class="btn" data-act="focus-from">看起点</button>
      <button class="btn" data-act="focus-to">看终点</button>
      <button class="btn btn-danger" data-act="del-edge">删除这条边</button>
    </div>
  </div>`
}

function renderLegend() {
  tabLegend.innerHTML = `<div class="mech-legend">
    <div>
      <h4>节点</h4>
      <div class="mech-legend-row"><span class="mech-legend-swatch" style="background:rgba(56,189,248,.11);border:1.5px solid #38bdf8"></span>可观测（打「观」标）——病人身上能看出来</div>
      <div class="mech-legend-row"><span class="mech-legend-swatch" style="background:rgba(52,211,153,.11);border:1.5px solid #34d399"></span>可干预（打「药」标）——有药作用在它上面</div>
      <div class="mech-legend-row"><span class="mech-legend-swatch" style="background:rgba(251,146,60,.09);border:1.5px dashed #fb923c"></span>起因——六淫、体质、情志、误治</div>
      <div class="mech-legend-row"><span class="mech-legend-swatch" style="background:rgba(148,163,184,.07);border:1.5px dashed #6b7f96"></span>黑箱——既看不见、也没药能到</div>
      <div class="mech-legend-row"><span class="mf-mono">∧ / ∨</span>多条入边按「全部满足」还是「任一满足」合并</div>
    </div>
    <div>
      <h4>边的逻辑</h4>
      ${LOGICS.map(l => `<div class="mech-legend-row">
        <span class="mech-legend-line" style="border-color:${l.color};border-top-style:${l.dash ? 'dashed' : 'solid'}"></span>
        <span><b style="color:${l.color}">${l.label}</b> ${esc(l.hint)}</span>
      </div>`).join('')}
    </div>
    <div>
      <h4>为什么要区分必然 / 可能</h4>
      <div class="mf-mono" style="line-height:1.75">
        必然边是<b style="color:var(--accent-text)">排除器</b>：果不出现，因就可以划掉。<br>
        可能边只是削弱：果不出现，什么也说明不了。<br>
        一条链全是「可能」，它什么都能解释，也就什么都没说。
      </div>
    </div>
    <div>
      <h4>这张网怎么才算立住了</h4>
      <div class="mf-mono" style="line-height:1.75">
        拿一份真实医案：<br>
        ① 从症状点亮可观测节点<br>
        ② 往上溯因，得到异常事件集<br>
        ③ 看这些异常事件的靶点，是否能唯一指向开出去的那个方<br>
        ④ 给药后，观测应当消失<br>
        任何一步对不上，就是这张网里有一条知识错了。
      </div>
    </div>
    <div>
      <h4>「推演」页签在算三件事</h4>
      <div class="mf-mono" style="line-height:1.8">
        <b style="color:var(--accent-text)">① 正常生理过程</b><br>
        什么都不注入 → 全是常态，一条异常都推不出来。这就是「正常」。<br><br>
        <b style="color:var(--accent-text)">② 异常怎么传下去</b><br>
        注入一个起因，按轮次一层层推。每一轮 = 一步传导，<br>
        轮次就是生理过程的先后顺序。<br><br>
        <b style="color:var(--accent-text)">③ 药怎么干预</b><br>
        干预边把靶点推到指定状态；如果上游的因还在，会标「因未除」；<br>
        禁忌条件命中时（guardNode 处于 guardState），这条干预直接失效。
      </div>
    </div>
    <div>
      <h4>三态传播规则</h4>
      <div class="mf-mono" style="line-height:1.8">
        正常(0) &lt; 可能(1) &lt; 异常(2)<br>
        <b>可能是会传染的</b>：可能的因推不出确定的果，只能推出「可能」。<br>
        没有这条规则，模型会把猜测当事实。<br><br>
        ∧ 汇合取<b>最弱</b>的一环；∨ 汇合取<b>最强</b>的那个；<br>
        抑制边把已经出现的果往下压一级。
      </div>
    </div>
  </div>`
}

// ============================================================
// 渲染 —— 推演面板
// ============================================================

const OBS_VALUES = [
  { v: 'abnormal', label: '异常' },
  { v: 'normal', label: '正常' },
  { v: 'unknown', label: '未问' }
]

function simObservables() {
  return S.nodes.filter(n => n.observable)
}
function simDrugs() {
  return S.nodes.filter(n => n.intervenable && (n.kind === 'drug' || n.kind === 'formula'))
}

function runSim() {
  const cfg = {
    inject: S.simCfg.inject.slice(),
    observe: Object.keys(S.simCfg.observe).map(id => ({ id, value: S.simCfg.observe[id] })),
    drugs: [...S.simCfg.drugs]
  }
  S.sim = analyze({ nodes: S.nodes, edges: S.edges }, cfg)
  render()
  renderSim()
}

// ---- 状态快照 ----------------------------------------------------
// 一个快照 = 一次推演的完整输入（假设 + 观测 + 用药）。
// 「正常 / 寒邪袭表 / 麻黄汤后」就是三个快照，并排一看就知道状态被扭转了。

function scenarioOf(id) { return S.scenarios.find(s => s.id === id) || null }

function runScenario(scn) {
  return simulate({ nodes: S.nodes, edges: S.edges }, {
    inject: scn.inject || [],
    observe: Object.keys(scn.observe || {}).map(id => ({ id, value: scn.observe[id] })),
    drugs: scn.drugs || [],
    lockObservations: false
  })
}

function applyScenario(id) {
  const scn = scenarioOf(id)
  if (!scn) return
  S.simCfg = {
    inject: scn.inject.map(i => ({ id: i.id, state: i.state || '' })),
    observe: Object.assign({}, scn.observe),
    drugs: new Set(scn.drugs)
  }
  S.activeScn = id
  runSim()
  toast('切到状态「' + scn.name + '」')
}

function saveCurrentAsScenario() {
  const name = (window.prompt('把这个机体状态叫什么？（例如：寒邪袭表 / 麻黄汤后）') || '').trim()
  if (!name) return
  const scn = {
    id: uid('s'),
    name: name.slice(0, 40),
    inject: S.simCfg.inject.map(i => ({ id: i.id, state: i.state || '' })),
    observe: Object.assign({}, S.simCfg.observe),
    drugs: [...S.simCfg.drugs]
  }
  // 同名就覆盖，避免存出一堆重名状态
  const old = S.scenarios.findIndex(s => s.name === scn.name)
  if (old >= 0) { scn.id = S.scenarios[old].id; S.scenarios[old] = scn }
  else S.scenarios.push(scn)
  S.activeScn = scn.id
  setDirty(true)
  renderSim()
  toast('已存为状态「' + scn.name + '」' + (S.scenarios.length >= 2 ? '，可以并排对比了' : ''), 'ok')
}

function deleteScenario(id) {
  const scn = scenarioOf(id)
  if (!scn) return
  if (!window.confirm('删掉状态「' + scn.name + '」？')) return
  S.scenarios = S.scenarios.filter(s => s.id !== id)
  if (S.activeScn === id) S.activeScn = ''
  setDirty(true)
  renderSim()
}

function scenarioBar() {
  const btns = S.scenarios.map(s => `<button class="scn${S.activeScn === s.id ? ' on' : ''}"
      data-scn="${esc(s.id)}" title="切到这个状态（${s.inject.length} 个假设 / ${s.drugs.length} 味药）">
      ${esc(s.name)}</button>`).join('')
  return `<div class="mf-sec">
    <div class="mf-sec-head"><span>机体状态</span>
      <span class="mf-mono">${S.scenarios.length ? '点一下切过去' : '先存一个'}</span></div>
    <div class="scn-bar">
      ${btns}
      <button class="scn scn-add" data-act="save-scn">＋ 把当前存成状态</button>
    </div>
    ${S.scenarios.length >= 2 ? '' :
      '<div class="mf-mono">状态 = 一组「假设 + 观测 + 用药」。存出两个以上，下面就会出现并排对比：正常 → 病态 → 药后。</div>'}
  </div>`
}

/** 并排对比：每个状态跑一遍推演，只列取值有差异的节点 */
function scenarioCompare() {
  if (S.scenarios.length < 2) return ''
  const runs = S.scenarios.map(s => runScenario(s))
  const rows = []
  for (const n of S.nodes) {
    const vals = runs.map(r => (r.status[n.id] ? r.status[n.id].state : n.states[0]))
    if (vals.every(v => v === vals[0])) continue
    rows.push({ n, vals })
  }
  if (!rows.length) {
    return `<div class="mf-sec"><div class="mf-sec-head"><span>状态对比</span></div>
      <div class="mf-mono">这几个状态下所有节点的取值完全一样——它们其实是同一个状态。</div></div>`
  }

  const head = `<div class="cmp-row cmp-head">
    <span class="cmp-name">节点</span>
    ${S.scenarios.map(s => `<span class="cmp-cell">${esc(s.name)}<button class="mf-del" data-del-scn="${esc(s.id)}" title="删掉这个状态">✕</button></span>`).join('')}
  </div>`

  const body = rows.map(({ n, vals }) => {
    const cells = vals.map((v, i) => {
      const normal = v === n.states[0]
      // 跟上一个状态比：异常→正常 是「扭转回来了」，正常→异常 是「扭转出去/副作用」
      let mark = ''
      if (i > 0) {
        const prevNormal = vals[i - 1] === n.states[0]
        if (!prevNormal && normal) mark = '<i class="cmp-up" title="被扭转回来了">↑</i>'
        else if (prevNormal && !normal) mark = '<i class="cmp-down" title="变成了异常（药把它推到不利的一侧？）">↓</i>'
      }
      return `<span class="cmp-cell ${normal ? 'v-ok' : 'v-bad'}">${esc(v)}${mark}</span>`
    }).join('')
    return `<div class="cmp-row"><span class="cmp-name">${esc(n.title)}</span>${cells}</div>`
  }).join('')

  return `<div class="mf-sec">
    <div class="mf-sec-head"><span>状态对比</span>
      <span class="mf-mono">${rows.length} 个节点有变化 / 共 ${S.nodes.length}</span></div>
    <div class="cmp">${head}${body}</div>
    <div class="mf-mono">↑ 表示比上一个状态扭回常态，↓ 表示被推到了异常。只列有差异的节点。</div>
  </div>`
}

function resetSim() {
  S.sim = null
  S.simCfg = { inject: [], observe: {}, drugs: new Set() }
  S.activeScn = ''
  render()
  renderSim()
}

function statusChip(st) {
  const cls = st === STATUS.abnormal ? 'lv-bad' : st === STATUS.possible ? 'lv-warn' : 'lv-ok'
  return `<span class="sim-chip ${cls}">${STATUS_LABEL[st]}</span>`
}

function renderSim() {
  if (!tabSim || tabSim.classList.contains('hidden')) return
  if (!S.nodes.length) {
    tabSim.innerHTML = emptyHint('画布是空的，没有可推演的东西。')
    return
  }

  const injectRows = S.simCfg.inject.map((inj, i) => {
    const n = byId(inj.id)
    return `<div class="mf-link">
      <span class="mf-link-logic" style="color:${'#fb923c'}">注入</span>
      <span class="mf-link-name">${esc(n ? n.title : inj.id)}${inj.state ? ' · ' + esc(inj.state) : ''}</span>
      <button class="mf-del" data-act="uninject" data-i="${i}" title="撤掉这个假设">✕</button>
    </div>`
  }).join('') || '<div class="mf-mono">（还没有假设：点下面的按钮注入一个异常事件）</div>'

  const obsRows = simObservables().map(n => {
    const cur = S.simCfg.observe[n.id] || 'unknown'
    const btns = OBS_VALUES.map(o =>
      `<button class="sim-ob${cur === o.v ? ' on' : ''}" data-ob="${esc(n.id)}" data-val="${o.v}">${o.label}</button>`).join('')
    return `<div class="sim-row"><span class="sim-row-name">${esc(n.title)}</span>
      <span class="sim-tri">${btns}</span></div>`
  }).join('') || '<div class="mf-mono">这张网还没有「可观测」节点，先去节点面板打「观」标</div>'

  const drugRows = simDrugs().map(n =>
    `<label class="mf-inline"><input type="checkbox" data-drug="${esc(n.id)}"${S.simCfg.drugs.has(n.id) ? ' checked' : ''}>
      ${esc(n.title)}<span class="mf-mono">${esc(KIND_LABEL[n.kind] || '')}</span></label>`
  ).join('') || '<div class="mf-mono">这张网还没有可干预的方 / 药</div>'

  const nodeOpts = S.nodes.map(n =>
    `<option value="${esc(n.id)}">${esc(n.title)}${n.observable ? '（观）' : ''}</option>`).join('')

  tabSim.innerHTML = `<div class="mech-insp">
    ${scenarioBar()}

    <div class="mf-sec">
      <div class="mf-sec-head"><span>① 假设：注入一个异常事件</span><span class="mf-mono">起点的错</span></div>
      <select id="sim-inject-node">${nodeOpts}</select>
      <div class="mf-row">
        <select id="sim-inject-state"><option value="">（用默认异常态）</option></select>
        <button class="btn" data-act="inject" style="flex:0 0 84px">注入</button>
      </div>
      ${injectRows}
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>② 观测：病人身上问到的</span><span class="mf-mono">果</span></div>
      ${obsRows}
    </div>

    <div class="mf-sec">
      <div class="mf-sec-head"><span>③ 用药</span><span class="mf-mono">勾了才在推演里生效</span></div>
      ${drugRows}
    </div>

    <div class="mf-btns">
      <button class="btn btn-primary" data-act="run">推演</button>
      <button class="btn" data-act="reset">复位</button>
    </div>

    ${S.sim ? renderSimResult() : emptyHint(
      '还没推演。<br><br>① 注入一个起因（或者先只填观测，让下面「候选起因」倒推）；' +
      '② 把病人说的情况填上；③ 需要的话勾一个方。<br><br>推演会按<b>轮次</b>把异常一层层传下去，' +
      '轮次就是生理过程的先后顺序。'
    )}

    ${scenarioCompare()}
  </div>`

  syncInjectStateOptions()
}

function syncInjectStateOptions() {
  const sel = $('sim-inject-node')
  const stateSel = $('sim-inject-state')
  if (!sel || !stateSel) return
  const n = byId(sel.value)
  const cur = stateSel.value
  stateSel.innerHTML = '<option value="">（用默认异常态）</option>' +
    (n ? n.states.map(st => `<option value="${esc(st)}">${esc(st)}</option>`).join('') : '')
  if (n && n.states.includes(cur)) stateSel.value = cur
}

function renderSimResult() {
  const r = S.sim
  // 勾了药就看「用药后」那一遍；没勾就看现状
  const shown = r.after || r.base
  const parts = []

  // ---- 矛盾 ----
  if (r.contradictions.length) {
    parts.push(`<div class="mf-sec">
      <div class="mf-sec-head"><span style="color:var(--danger)">假设被推翻 / 链条不够</span>
        <span class="mf-mono">${r.contradictions.length} 条</span></div>
      ${r.contradictions.map(c => `<div class="sim-issue ${c.kind === 'contradiction' ? 'lv-bad' : 'lv-warn'}">
        <b>${esc(c.title)}</b><div>${esc(c.message)}</div></div>`).join('')}
    </div>`)
  }

  // ---- 轮次时间线 ----
  const drugsOn = [...S.simCfg.drugs].length > 0
  parts.push(`<div class="mf-sec">
    <div class="mf-sec-head"><span>推演过程${drugsOn ? '（含用药）' : ''}</span>
      <span class="mf-mono">${shown.rounds.length} 轮${shown.converged ? '' : ' · 未收敛'}</span></div>
    ${shown.rounds.length ? shown.rounds.map(rd => `<div class="sim-round">
      <div class="sim-round-head">第 ${rd.round} 轮</div>
      ${rd.added.map(a => {
        const src = a.why && a.why.length
          ? a.why.map(w => nodeTitle(w.from) + '·' + (LOGIC_BY_ID[w.logic] || {}).label).join(' + ')
          : ''
        return `<div class="sim-round-item">
          ${statusChip(a.status)}<span class="sim-round-name">${esc(a.title)}</span>
          <span class="sim-round-state">${esc(a.state)}</span>
          ${src ? `<span class="mf-mono">${esc(src)}</span>` : ''}
        </div>`
      }).join('')}
    </div>`).join('')
      : (drugsOn
        ? '<div class="mf-mono">全静——药把异常挡住了，一条都没被推出来。这就是「吃到正常」。</div>'
        : '<div class="mf-mono">全静——没有异常被推出来。这就是「正常」。</div>')}
  </div>`)

  // ---- 观测对照 ----
  const obsPred = r.observations.filter(o => o.observed !== 'unknown' || o.predicted !== STATUS.normal)
  parts.push(`<div class="mf-sec">
    <div class="mf-sec-head"><span>观测对照（推论 vs 病人）</span></div>
    ${obsPred.length ? obsPred.map(o => {
      const icon = o.verdict === 'contradiction' ? '<span style="color:var(--danger)">✗ 打脸</span>'
        : o.verdict === 'unexplained' ? '<span style="color:var(--warn)">? 解释不了</span>'
          : o.verdict === 'agree' ? '<span style="color:var(--ok)">✓</span>'
            : '<span class="mf-mono">未问</span>'
      const obsText = o.observed === 'abnormal' ? '异常' : o.observed === 'normal' ? '正常' : '—'
      return `<div class="sim-row"><span class="sim-row-name">${esc(o.title)}</span>
        <span class="sim-row-val">${statusChip(o.predicted)}</span>
        <span class="sim-row-val mf-mono">病人：${obsText}</span>
        <span class="sim-row-val">${icon}</span></div>`
    }).join('') : '<div class="mf-mono">（没有任何推论，也没有任何观测）</div>'}
  </div>`)

  // ---- 该问什么 ----
  if (r.questions.length) {
    parts.push(`<div class="mf-sec">
      <div class="mf-sec-head"><span>下一步该问</span><span class="mf-mono">按现在的假设</span></div>
      ${r.questions.map(q => `<div class="sim-row">
        <span class="sim-row-name">${esc(q.title)}</span>
        <span class="sim-row-val">${statusChip(q.predicted)}</span>
      </div><div class="mf-mono" style="padding:0 0 4px 2px">${esc(q.why)}</div>`).join('')}
    </div>`)
  }

  // ---- 候选起因（溯因） ----
  if (r.candidates.length) {
    parts.push(`<div class="mf-sec">
      <div class="mf-sec-head"><span>候选起因（倒推）</span><span class="mf-mono">谁能解释这组观测</span></div>
      ${r.candidates.slice(0, 6).map(c => `<div class="mf-link" data-act="adopt" data-id="${esc(c.id)}"
        title="点一下把它当成假设注入">
        <span class="mf-link-logic">${c.score > 0 ? '+' + c.score : c.score}</span>
        <span class="mf-link-name">${esc(c.title)}</span>
        <span class="mf-mono">中${c.hits} 反${c.contradictions} 漏${c.unexplained}</span>
      </div>`).join('')}
    </div>`)
  }

  // ---- 用药效果 ----
  const eff = r.drugEffects.filter(d => d.applied).slice(0, 6)
  if (eff.length && r.askedAbnormal.length) {
    parts.push(`<div class="mf-sec">
      <div class="mf-sec-head"><span>哪个方能修回来</span><span class="mf-mono">按现有观测</span></div>
      ${eff.map(d => `<div class="sim-row">
        <span class="sim-row-name">${esc(d.title)}</span>
        <span class="sim-row-val mf-mono">修好 ${d.repaired.length} / 还剩 ${d.stillAbnormal.length}</span>
        ${d.blocked.length ? `<span class="sim-row-val" style="color:var(--danger)">禁忌 ${esc(d.blocked.join('、'))}</span>` : ''}
      </div>`).join('')}
    </div>`)
  }

  // ---- 选定药的用药前后 ----
  if (r.after) {
    const rows = r.askedAbnormal.map(id => {
      const before = r.base.status[id] ? r.base.status[id].status : STATUS.normal
      const aft = r.after.status[id] ? r.after.status[id].status : STATUS.normal
      return `<div class="sim-row">
        <span class="sim-row-name">${esc(nodeTitle(id))}</span>
        <span class="sim-row-val">${statusChip(before)} → ${statusChip(aft)}</span>
      </div>`
    }).join('')
    const blocked = r.after.blockedTreat
    const remains = Object.keys(r.after.status).filter(id => r.after.status[id].causeRemains)
    parts.push(`<div class="mf-sec">
      <div class="mf-sec-head"><span>用药后预测</span></div>
      ${rows || '<div class="mf-mono">（还没填任何「异常」的观测）</div>'}
      ${blocked.length ? `<div class="sim-issue lv-bad"><b>禁忌命中</b><div>${
        blocked.map(b => `${esc(b.drug)} → ${esc(nodeTitle(b.to))}：${esc(b.guardTitle)}=${esc(b.guardState)}，这条干预不成立`).join('<br>')
      }</div></div>` : ''}
      ${remains.length ? `<div class="sim-issue lv-warn"><b>因未除</b><div>这些环节是被药压下去的，不是因消失了：${
        remains.slice(0, 5).map(id => esc(nodeTitle(id))).join('、')
      }。静态模型里想表达「汗出邪解」，得在图上再画一条线。</div></div>` : ''}
    </div>`)
  }

  return parts.join('')
}

// ============================================================
// 编辑操作
// ============================================================

function selectNode(id) {
  S.sel = id ? { t: 'node', id } : null
  render()
  renderInspector()
  renderList()
}
function selectEdge(id) {
  S.sel = id ? { t: 'edge', id } : null
  render()
  renderInspector()
  renderList()
}

function createNode(world, title, kind) {
  const defaults = {
    event: ['常态', '异常'],
    factor: ['无', '有'],
    formula: ['未用', '已用'],
    drug: ['未用', '已用']
  }
  const n = {
    id: uid('n'),
    title: title || '新事件',
    kind: kind || 'event',
    states: (defaults[kind] || defaults.event).slice(),
    state: (defaults[kind] || defaults.event)[0],
    observable: false,
    obsRef: '',
    cost: kind === 'event' ? 0 : 0,
    intervenable: kind === 'formula' || kind === 'drug',
    drugRef: '',
    combine: 'and',
    note: '',
    x: Math.round(world.x - NODE_W / 2),
    y: Math.round(world.y - NODE_H / 2)
  }
  S.nodes.push(n)
  S.sim = null
  setDirty(true)
  selectNode(n.id)
  renderChecks()
  return n
}

function createEdge(from, to, logic) {
  if (from === to) return null
  if (S.edges.some(e => e.from === from && e.to === to && e.logic === (logic || 'necessary'))) {
    toast('这条边已经有了')
    return null
  }
  const e = {
    id: uid('e'),
    from,
    to,
    logic: logic || 'necessary',
    toState: '',
    guard: '',
    note: ''
  }
  S.edges.push(e)
  S.sim = null
  setDirty(true)
  selectEdge(e.id)
  renderChecks()
  return e
}

function deleteNode(id) {
  const inc = S.edges.filter(e => e.from === id || e.to === id)
  if (inc.length && !window.confirm(`「${nodeTitle(id)}」上挂着 ${inc.length} 条边，一起删掉？`)) return
  S.nodes = S.nodes.filter(n => n.id !== id)
  S.edges = S.edges.filter(e => e.from !== id && e.to !== id)
  S.sim = null
  if (S.sel && S.sel.id === id) S.sel = null
  setDirty(true)
  render()
  renderInspector()
  renderList()
  renderChecks()
}

function deleteEdge(id) {
  S.edges = S.edges.filter(e => e.id !== id)
  S.sim = null
  if (S.sel && S.sel.id === id) S.sel = null
  setDirty(true)
  render()
  renderInspector()
  renderList()
  renderChecks()
}

// ============================================================
// 新建节点弹窗
// ============================================================

function openNewNodeDialog(world) {
  S.spot = world
  let kind = 'event'
  modalHost.classList.remove('hidden')
  modal.innerHTML = `
    <div class="modal-head"><span>新建事件节点</span>
      <button class="modal-x" data-act="cancel">✕</button></div>
    <div class="modal-body">
      <div class="mech-new">
        <div class="mf">
          <div class="mf-label">名称</div>
          <input type="text" id="mn-title" placeholder="例如：腠理闭塞" autocomplete="off">
        </div>
        <div class="mf">
          <div class="mf-label">类型</div>
          <div class="mech-new-kinds" id="mn-kinds">
            ${KINDS.map(k => `<button class="mech-new-kind${k.id === kind ? ' on' : ''}" data-kind="${k.id}">
              <b>${k.label}</b><span>${esc(k.hint)}</span></button>`).join('')}
          </div>
        </div>
        <div class="mf">
          <div class="mf-label">状态<span class="mf-hint">逗号分隔，第一个是常态。例如「开, 闭」</span></div>
          <input type="text" id="mn-states" placeholder="常态, 异常" autocomplete="off">
        </div>
        <div class="mf-btns">
          <button class="btn" data-act="cancel">取消</button>
          <button class="btn btn-primary" data-act="ok">创建</button>
        </div>
      </div>
    </div>`
  const input = $('mn-title')
  input.focus()

  const pickKind = k => {
    kind = k
    for (const b of $('mn-kinds').querySelectorAll('.mech-new-kind')) {
      b.classList.toggle('on', b.dataset.kind === k)
    }
    const dflt = { event: '常态, 异常', factor: '无, 有', formula: '未用, 已用', drug: '未用, 已用' }[k]
    $('mn-states').value = dflt
    $('mn-states').placeholder = dflt
  }
  pickKind('event')

  const close = () => {
    modalHost.classList.add('hidden')
    modal.innerHTML = ''
    modal.onclick = null
    modal.onkeydown = null
  }

  $('mn-kinds').addEventListener('click', ev => {
    const b = ev.target.closest('[data-kind]')
    if (b) pickKind(b.dataset.kind)
  })

  const ok = () => {
    const title = input.value.trim()
    if (!title) { input.focus(); return }
    const raw = $('mn-states').value.split(/[,，、\s]+/).filter(Boolean)
    const n = createNode(S.spot, title, kind)
    if (raw.length >= 1) {
      const states = raw.length >= 2 ? raw : [raw[0], '异常']
      n.states = states
      n.state = states[0]
      // 新建后默认落在「异常」这一态，方便直接看效果
      n.state = states[1]
    }
    close()
    setDirty(true)
    render()
    renderInspector()
    renderList()
    renderChecks()
    input.value = ''
  }

  // 用 onclick / onkeydown 赋值（而不是 addEventListener），
  // 这样反复打开弹窗不会累积监听器
  modal.onclick = ev => {
    const b = ev.target.closest('[data-act]')
    if (!b) return
    if (b.dataset.act === 'cancel') close()
    if (b.dataset.act === 'ok') ok()
  }
  modal.onkeydown = ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); ok() }
    if (ev.key === 'Escape') close()
  }
}

// ============================================================
// 交互
// ============================================================

function fitView() {
  if (!S.nodes.length) {
    S.view = { k: 1, x: 40, y: 40 }
    render()
    return
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const n of S.nodes) {
    x0 = Math.min(x0, n.x)
    y0 = Math.min(y0, n.y)
    x1 = Math.max(x1, n.x + NODE_W)
    y1 = Math.max(y1, n.y + NODE_H)
  }
  const w = svg.clientWidth || 1200
  const h = svg.clientHeight || 800
  const pad = 60
  const k = clamp(Math.min((w - pad * 2) / Math.max(1, x1 - x0), (h - pad * 2) / Math.max(1, y1 - y0)), 0.15, 1.6)
  S.view.k = k
  S.view.x = (w - (x1 - x0) * k) / 2 - x0 * k
  S.view.y = (h - (y1 - y0) * k) / 2 - y0 * k
  render()
}

function centerOn(id) {
  const n = byId(id)
  if (!n) return
  const w = svg.clientWidth || 1200
  const h = svg.clientHeight || 800
  S.view.x = w / 2 - (n.x + NODE_W / 2) * S.view.k
  S.view.y = h / 2 - (n.y + NODE_H / 2) * S.view.k
  render()
}

function zoomAt(clientX, clientY, factor) {
  const p = localPoint(clientX, clientY)
  const k2 = clamp(S.view.k * factor, 0.15, 3)
  const wx = (p.x - S.view.x) / S.view.k
  const wy = (p.y - S.view.y) / S.view.k
  S.view.k = k2
  S.view.x = p.x - wx * k2
  S.view.y = p.y - wy * k2
  render()
}

/** 分层整理：按因果深度从左到右排，断开的分量上下叠放 */
function tidy() {
  indexNodes()
  const inc = new Map()
  const outg = new Map()
  for (const e of S.edges) {
    if (!outg.has(e.from)) outg.set(e.from, [])
    outg.get(e.from).push(e.to)
    if (!inc.has(e.to)) inc.set(e.to, [])
    inc.get(e.to).push(e.from)
  }
  const depth = new Map()
  const roots = S.nodes.filter(n => !(inc.get(n.id) || []).length)
  const queue = roots.map(n => n.id)
  for (const id of queue) depth.set(id, 0)
  let guard = 0
  while (queue.length && guard++ < 50000) {
    const cur = queue.shift()
    const d = depth.get(cur) || 0
    for (const nx of (outg.get(cur) || [])) {
      if (depth.has(nx)) continue
      depth.set(nx, d + 1)
      queue.push(nx)
    }
  }
  // 没被遍历到的（成环的部分）：按已有深度倒推一个
  for (const n of S.nodes) if (!depth.has(n.id)) depth.set(n.id, 0)

  // 按深度分列；每列内保持原有纵向顺序
  const cols = new Map()
  for (const n of S.nodes) {
    const d = depth.get(n.id)
    if (!cols.has(d)) cols.set(d, [])
    cols.get(d).push(n)
  }
  const order = [...cols.keys()].sort((a, b) => a - b)
  let yCursor = 0
  for (const d of order) {
    const items = cols.get(d).sort((a, b) => a.y - b.y)
    items.forEach((n, i) => {
      n.x = 40 + d * (NODE_W + 120)
      n.y = yCursor + i * (NODE_H + 34)
    })
    yCursor += items.length * (NODE_H + 34) + 50
  }
  setDirty(true)
  fitView()
  toast('已按因果深度重排', 'ok')
}

// ---- 画布事件 ----

svg.addEventListener('wheel', ev => {
  ev.preventDefault()
  zoomAt(ev.clientX, ev.clientY, ev.deltaY < 0 ? 1.12 : 1 / 1.12)
}, { passive: false })

svg.addEventListener('mousedown', ev => {
  const portEl = ev.target.closest ? ev.target.closest('[data-port]') : null
  const nodeEl = ev.target.closest ? ev.target.closest('[data-node]') : null
  const edgeEl = ev.target.closest ? ev.target.closest('[data-edge]') : null

  if (ev.button === 1 || (ev.button === 0 && ev.target === svg) ||
      (ev.button === 0 && ev.target.id === 'grid-rect')) {
    // 平移
    S.pan = { x: ev.clientX, y: ev.clientY, vx: S.view.x, vy: S.view.y }
    svg.classList.add('panning')
    ev.preventDefault()
    return
  }

  if (portEl) {
    const n = byId(portEl.dataset.port)
    if (!n) return
    const mode = ev.altKey ? 'inhibit' : ev.shiftKey ? 'possible' : 'necessary'
    const w = toWorld(ev.clientX, ev.clientY)
    S.link = { from: n.id, wx: w.x, wy: w.y, mode }
    svg.classList.add('linking')
    render()
    ev.preventDefault()
    return
  }

  if (nodeEl) {
    const n = byId(nodeEl.dataset.node)
    if (!n) return
    const w = toWorld(ev.clientX, ev.clientY)
    S.drag = { id: n.id, dx: n.x - w.x, dy: n.y - w.y }
    if (!S.sel || S.sel.t !== 'node' || S.sel.id !== n.id) selectNode(n.id)
    ev.preventDefault()
    return
  }

  if (edgeEl) {
    selectEdge(edgeEl.dataset.edge)
    ev.preventDefault()
  }
})

svg.addEventListener('dblclick', ev => {
  const nodeEl = ev.target.closest ? ev.target.closest('[data-node]') : null
  if (nodeEl) {
    const n = byId(nodeEl.dataset.node)
    if (n) { centerOn(n.id); return }
  }
  const edgeEl = ev.target.closest ? ev.target.closest('[data-edge]') : null
  if (edgeEl) return
  openNewNodeDialog(toWorld(ev.clientX, ev.clientY))
})

window.addEventListener('mousemove', ev => {
  if (S.pan) {
    S.view.x = S.pan.vx + (ev.clientX - S.pan.x)
    S.view.y = S.pan.vy + (ev.clientY - S.pan.y)
    render()
    return
  }
  if (S.drag) {
    const n = byId(S.drag.id)
    if (!n) return
    const w = toWorld(ev.clientX, ev.clientY)
    n.x = Math.round(w.x + S.drag.dx)
    n.y = Math.round(w.y + S.drag.dy)
    setDirty(true)
    render()
    return
  }
  if (S.link) {
    const w = toWorld(ev.clientX, ev.clientY)
    S.link.wx = w.x
    S.link.wy = w.y
    if (ev.shiftKey) S.link.mode = 'possible'
    else if (ev.altKey) S.link.mode = 'inhibit'
    render()
  }
})

window.addEventListener('mouseup', ev => {
  if (S.pan) {
    S.pan = null
    svg.classList.remove('panning')
    return
  }
  if (S.drag) {
    S.drag = null
    setDirty(true)
    renderList()
    return
  }
  if (S.link) {
    const el = document.elementFromPoint(ev.clientX, ev.clientY)
    const nodeEl = el && el.closest ? el.closest('[data-node]') : null
    const from = S.link.from
    const mode = S.link.mode
    S.link = null
    svg.classList.remove('linking')
    if (nodeEl && nodeEl.dataset.node !== from) {
      createEdge(from, nodeEl.dataset.node, mode)
    } else {
      render()
    }
  }
})

// ---- 检视器事件（委托）----

function onNodeFieldInput(ev) {
  const el = ev.target
  const f = el.dataset.f
  if (!f || !S.sel || S.sel.t !== 'node') return
  const n = byId(S.sel.id)
  if (!n) return

  if (f === 'observable' || f === 'intervenable') {
    n[f] = el.checked
    setDirty(true)
    render()
    renderInspector()
    renderChecks()
    return
  }
  if (f === 'cost') {
    n.cost = Math.max(0, Number(el.value) || 0)
    setDirty(true)
    return
  }
  if (f === 'states') {
    n.states = el.value.split(/[,，、\s]+/).filter(Boolean)
    if (n.states.length < 2) n.states = n.states.length ? [n.states[0], '异常'] : ['常态', '异常']
    if (!n.states.includes(n.state)) n.state = n.states[1] || n.states[0]
    setDirty(true)
    render()
    renderChecks()
    return
  }
  n[f] = el.value
  setDirty(true)
  render()
  if (f === 'title') renderList()
  if (f === 'obsRef' || f === 'drugRef') renderChecks()
}

tabNode.addEventListener('input', onNodeFieldInput)
tabNode.addEventListener('change', ev => {
  const f = ev.target.dataset && ev.target.dataset.f
  if (f === 'kind' || f === 'state' || f === 'states') {
    const n = byId(S.sel.id)
    if (n && f === 'kind') {
      const dflt = { event: ['常态', '异常'], factor: ['无', '有'], formula: ['未用', '已用'], drug: ['未用', '已用'] }[n.kind]
      if (dflt && n.states.join() !== dflt.join()) { n.states = dflt.slice(); n.state = dflt[0] }
      if (n.kind === 'drug' || n.kind === 'formula') n.intervenable = true
    }
    render()
    renderInspector()
    renderChecks()
  }
})

tabNode.addEventListener('click', ev => {
  const delEdgeBtn = ev.target.closest('[data-del-edge]')
  if (delEdgeBtn) { ev.stopPropagation(); deleteEdge(delEdgeBtn.dataset.delEdge); return }

  const goto = ev.target.closest('[data-goto]')
  if (goto) { selectNode(goto.dataset.goto); centerOn(goto.dataset.goto); return }

  const comb = ev.target.closest('[data-combine]')
  if (comb && S.sel && S.sel.t === 'node') {
    const n = byId(S.sel.id)
    if (!n) return
    n.combine = comb.dataset.combine
    setDirty(true)
    render()
    renderInspector()
    return
  }

  const act = ev.target.closest('[data-act]')
  if (!act) return
  if (act.dataset.act === 'del-node') deleteNode(S.sel.id)
  if (act.dataset.act === 'focus-node') centerOn(S.sel.id)
})

tabEdge.addEventListener('input', ev => {
  const f = ev.target.dataset.f
  if (!f || !S.sel || S.sel.t !== 'edge') return
  const e = S.edges.find(x => x.id === S.sel.id)
  if (!e) return
  if (f === 'sideEffect') {
    e.sideEffect = ev.target.checked
    setDirty(true)
    return
  }
  e[f] = ev.target.value
  setDirty(true)
  render()
})

tabEdge.addEventListener('change', ev => {
  const f = ev.target.dataset.f
  if (!f || !S.sel || S.sel.t !== 'edge') return
  if (f === 'guardNode') {
    // 换了禁忌节点，可选的状态表也换了：清掉旧状态并重建检视器
    const e = S.edges.find(x => x.id === S.sel.id)
    if (e) { e.guardState = ''; renderInspector() }
    return
  }
  if (f === 'toState' || f === 'fromState' || f === 'guardState') render()
})

tabEdge.addEventListener('click', ev => {
  const lp = ev.target.closest('[data-logic]')
  if (lp) {
    const e = S.edges.find(x => x.id === S.sel.id)
    if (!e) return
    e.logic = lp.dataset.logic
    setDirty(true)
    render()
    renderInspector()
    return
  }
  const act = ev.target.closest('[data-act]')
  if (!act) return
  const e = S.edges.find(x => x.id === S.sel.id)
  if (!e) return
  if (act.dataset.act === 'del-edge') deleteEdge(e.id)
  if (act.dataset.act === 'focus-from') { selectNode(e.from); centerOn(e.from) }
  if (act.dataset.act === 'focus-to') { selectNode(e.to); centerOn(e.to) }
})

// ---- 推演面板事件 ----

tabSim.addEventListener('change', ev => {
  const el = ev.target
  if (el.id === 'sim-inject-node') { syncInjectStateOptions(); return }
  if (el.dataset && el.dataset.drug) {
    const id = el.dataset.drug
    if (el.checked) S.simCfg.drugs.add(id)
    else S.simCfg.drugs.delete(id)
    if (S.sim) runSim()
    else renderSim()
  }
})

tabSim.addEventListener('click', ev => {
  const delScn = ev.target.closest('[data-del-scn]')
  if (delScn) { ev.stopPropagation(); deleteScenario(delScn.dataset.delScn); return }

  const scnBtn = ev.target.closest('[data-scn]')
  if (scnBtn) { applyScenario(scnBtn.dataset.scn); return }

  const obBtn = ev.target.closest('[data-ob]')
  if (obBtn) {
    const id = obBtn.dataset.ob
    const val = obBtn.dataset.val
    if (val === 'unknown') delete S.simCfg.observe[id]
    else S.simCfg.observe[id] = val
    if (S.sim) runSim()
    else renderSim()
    return
  }

  const act = ev.target.closest('[data-act]')
  if (!act) return
  const a = act.dataset.act

  if (a === 'inject') {
    const nodeSel = $('sim-inject-node')
    const stateSel = $('sim-inject-state')
    if (!nodeSel || !nodeSel.value) return
    const id = nodeSel.value
    const state = stateSel ? stateSel.value : ''
    const n = byId(id)
    if (!n) return
    // 同一个节点只保留一条假设，重复注入就替换掉
    S.simCfg.inject = S.simCfg.inject.filter(x => x.id !== id)
    S.simCfg.inject.push({ id, state })
    runSim()
    return
  }
  if (a === 'uninject') {
    S.simCfg.inject.splice(Number(act.dataset.i), 1)
    runSim()
    return
  }
  if (a === 'run') { runSim(); return }
  if (a === 'save-scn') { saveCurrentAsScenario(); return }
  if (a === 'reset') {
    resetSim()
    toast('已复位：全部回到常态')
    return
  }
  if (a === 'adopt') {
    const id = act.dataset.id
    if (!id) return
    S.simCfg.inject = [{ id, state: '' }]
    runSim()
    toast('已把「' + nodeTitle(id) + '」当成假设注入')
  }
})

// ---- tabs ----
$('mech-tabs').addEventListener('click', ev => {
  const b = ev.target.closest('.tab')
  if (b) switchTab(b.dataset.tab)
})

// ---- 左侧清单 / 体检 ----
$('mech-node-list').addEventListener('click', ev => {
  const row = ev.target.closest('[data-node]')
  if (!row) return
  selectNode(row.dataset.node)
  centerOn(row.dataset.node)
})

$('mech-search').addEventListener('input', ev => {
  S.filters.text = ev.target.value
  renderList()
})

$('mech-kind-filters').addEventListener('click', ev => {
  const b = ev.target.closest('[data-kind]')
  if (!b) return
  const k = b.dataset.kind
  if (S.filters.kinds.has(k)) S.filters.kinds.delete(k)
  else S.filters.kinds.add(k)
  b.classList.toggle('on', S.filters.kinds.has(k))
  renderList()
})

$('mech-flag-filters').addEventListener('click', ev => {
  const b = ev.target.closest('[data-flag]')
  if (!b) return
  const k = b.dataset.flag
  if (S.filters.flags.has(k)) S.filters.flags.delete(k)
  else S.filters.flags.add(k)
  b.classList.toggle('on', S.filters.flags.has(k))
  renderList()
})

$('mech-checks').addEventListener('click', ev => {
  const row = ev.target.closest('[data-ids]')
  if (!row) return
  const ids = row.dataset.ids.split(',').filter(Boolean)
  if (!ids.length) return
  S.filters.kinds.clear()
  S.filters.flags.clear()
  for (const b of $('mech-kind-filters').querySelectorAll('.seg')) b.classList.remove('on')
  for (const b of $('mech-flag-filters').querySelectorAll('.seg')) b.classList.remove('on')
  S.filters.text = ''
  $('mech-search').value = ''
  // 用「黑箱 / 可观测 / 可干预」的标记无法精确复现任意集合，
  // 所以这里直接跳到第一个，并在清单里高亮它
  selectNode(ids[0])
  centerOn(ids[0])
  if (ids.length > 1) toast(`共 ${ids.length} 个，先跳到第一个`)
})

// ---- 工具栏 ----
$('btn-zoom-in').addEventListener('click', () => {
  const r = svg.getBoundingClientRect()
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2)
})
$('btn-zoom-out').addEventListener('click', () => {
  const r = svg.getBoundingClientRect()
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2)
})
$('btn-fit').addEventListener('click', fitView)
$('btn-tidy').addEventListener('click', () => {
  if (S.nodes.length && !window.confirm('重新排布会覆盖手动拖出来的位置，继续？')) return
  tidy()
})
$('chk-edges').addEventListener('change', ev => { S.opts.edges = ev.target.checked; render() })
$('chk-state').addEventListener('change', ev => { S.opts.state = ev.target.checked; render() })
$('chk-path').addEventListener('change', ev => { S.opts.path = ev.target.checked; render() })
$('chk-guard').addEventListener('change', ev => { S.opts.guard = ev.target.checked; render() })

// ---- 顶栏 ----
$('btn-mech-save').addEventListener('click', save)
$('btn-mech-reload').addEventListener('click', () => {
  if (S.dirty && !window.confirm('有未保存的改动，确定丢弃并重新载入？')) return
  load()
})
$('btn-mech-clear').addEventListener('click', () => {
  if (!S.nodes.length) { toast('画布已经是空的'); return }
  if (!window.confirm(`清空画布上全部 ${S.nodes.length} 个节点、${S.edges.length} 条边？\n（清空后要先保存才会写盘，也可以重新载入示例）`)) return
  S.nodes = []
  S.edges = []
  S.sel = null
  setDirty(true)
  render()
  renderInspector()
  renderList()
  renderChecks()
})
$('btn-mech-example').addEventListener('click', async () => {
  if (S.dirty && !window.confirm('有未保存的改动，载入示例会覆盖当前画布。继续？')) return
  try {
    const g = await apiGet('/api/mech/example?id=mahuang_tang')
    adopt(g)
    setDirty(true)
    render()
    renderInspector()
    renderList()
    renderChecks()
    fitView()
    toast('已载入麻黄汤示例（记得保存才会写盘）', 'ok')
  } catch (e) {
    toast('载入示例失败：' + e.message, 'err')
  }
})
$('btn-mech-export').addEventListener('click', () => {
  const data = JSON.stringify({
    version: 1, name: S.name, note: S.note,
    nodes: S.nodes, edges: S.edges, scenarios: S.scenarios, view: S.view
  }, null, 2)
  const blob = new Blob([data], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'mechanism-graph.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})

// ---- 键盘 ----
window.addEventListener('keydown', ev => {
  const tag = (ev.target.tagName || '').toLowerCase()
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target.isContentEditable

  if (ev.key === 'Escape') {
    if (!modalHost.classList.contains('hidden')) return
    S.sel = null
    S.link = null
    svg.classList.remove('linking')
    render()
    renderInspector()
    renderList()
    return
  }
  if (typing) return

  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
    ev.preventDefault()
    save()
    return
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (!S.sel) return
    ev.preventDefault()
    if (S.sel.t === 'node') deleteNode(S.sel.id)
    else deleteEdge(S.sel.id)
    return
  }
  if (ev.key === 'f' || ev.key === 'F') { fitView(); return }
  if (ev.key === '+' || ev.key === '=') {
    const r = svg.getBoundingClientRect()
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1.2)
  }
  if (ev.key === '-') {
    const r = svg.getBoundingClientRect()
    zoomAt(r.left + r.width / 2, r.top + r.height / 2, 1 / 1.2)
  }
})

window.addEventListener('beforeunload', ev => {
  if (!S.dirty) return
  ev.preventDefault()
  ev.returnValue = ''
})

// ============================================================
// 保存 / 载入 / 启动
// ============================================================

async function save() {
  try {
    const r = await apiPost('/api/mech/save', {
      graph: {
        version: 1,
        name: S.name,
        note: S.note,
        nodes: S.nodes,
        edges: S.edges,
        scenarios: S.scenarios,
        view: S.view
      }
    })
    setDirty(false)
    const c = r.counts || {}
    toast(`已保存到 ${r.file}（${c.nodes} 节点 / ${c.edges} 边）` +
      (r.savedBy ? `，保存人 ${r.savedBy}` : '') +
      (r.backup ? `，旧版本备份在 ${r.backup}` : ''), 'ok')
    S.updatedBy = r.savedBy || S.updatedBy
    $('status-left').textContent = '已保存 ' + new Date().toLocaleTimeString() +
      (S.updatedBy ? ' · ' + S.updatedBy : '')
  } catch (e) {
    toast('保存失败：' + e.message, 'err')
  }
}

async function load() {
  try {
    const g = await apiGet('/api/mech/load')
    adopt(g)
    S.file = g.file || ''
    S.examples = g.examples || []
    setDirty(false)
    render()
    renderInspector()
    renderList()
    renderChecks()
    renderLegend()
    fitView()
    $('status-left').textContent = '已载入 ' + S.file + (S.updatedBy ? ' · 最后保存 ' + S.updatedBy : '')
    if (g.error) toast(g.error, 'err')
    else if (g.missing) toast('还没有画布文件，已经准备了一份空白的', 'warn')
  } catch (e) {
    toast('载入失败：' + e.message, 'err')
    $('status-left').textContent = '载入失败'
  }
}

async function loadRefs() {
  try {
    const r = await apiGet('/api/mech/refs')
    S.refs = { symptoms: r.symptoms || [], summaries: r.summaries || [], formulas: r.formulas || [] }
    $('dl-obs').innerHTML = S.refs.symptoms
      .map(s => `<option value="${esc(s.name)}">${esc(s.title)}</option>`).join('')
    $('dl-drug').innerHTML = S.refs.formulas
      .map(s => `<option value="${esc(s.name)}">${esc(s.title)}</option>`).join('')
    renderChecks()
  } catch (e) {
    // 拿不到就只是少了补全和「关联节点不存在」这一项检查，不影响画布
  }
}

// 同一个页面有两个入口：
//   dev 端      /mech.html   （本机开发用，旁边就是插件画布 index.html）
//   平台管理员端 /mech/       （登录后进，旁边是 /canvas/ 条文画布）
// 顶栏那个「回上一个画布」的按钮要跟着换地方。
//
// 注意别用 startsWith('/mech') 判断——开发端自己的 /mech.html 也满足，
// 会把按钮错指到平台上才有的 /canvas/。平台入口只有 /mech 和 /mech/… 两种。
// 导出它只为了测试能直接喂不同的 pathname 进来（见 dev/mech-uitest.js）。
export function adaptHostChrome() {
  const pathname = typeof location !== 'undefined' ? String(location.pathname || '') : ''
  const onPlatform = pathname === '/mech' || pathname.indexOf('/mech/') === 0

  const pluginsBtn = $('btn-goto-plugins')
  if (pluginsBtn) {
    if (onPlatform) {
      pluginsBtn.href = '/canvas/'
      pluginsBtn.textContent = '条文画布'
      pluginsBtn.title = '回到条文画布（医生 / 管理员工作台）'
    } else {
      pluginsBtn.href = './index.html'
      pluginsBtn.textContent = '插件画布'
      pluginsBtn.title = '回到插件画布'
    }
  }
  const homeBtn = $('btn-goto-home')
  if (homeBtn) homeBtn.classList.toggle('hidden', !onPlatform)
  const host = $('mech-host')
  if (host) host.textContent = onPlatform ? '平台 · 管理员' : '管理员'
}

async function boot() {
  adaptHostChrome()
  renderLegend()
  await loadRefs()
  await load()
  window.addEventListener('resize', () => render())
}

boot()
