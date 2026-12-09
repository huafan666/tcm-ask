// dev/public/js/app.js
// 开发端主控：装配画布 / 面板 / 工具栏 / 保存流程 / 快捷键

import {
  S, loadGraph, on, emit, allNodes, node, pendingChanges, hasChanges, markSaved, buildPayload,
  undo, redo, renameNode, deleteNode, usersOf, update, recomputeDirty, addNode, addCondition
} from './store.js'
import * as api from './api.js'
import { initCanvas, render, fitView, setView, restoreView, zoomBy, relayoutAll, centerOn, hooks } from './canvas.js'
import * as inspector from './inspector.js'
import * as panels from './panels.js'
import { toast, openModal, confirmDialog, promptDialog, showSourceDialog, esc, el } from './ui.js'
import { autoLayout, nodeSize } from './layout.js'
import { isValidNodeName, NAME_MAX } from './parse-rules.js'
import {
  SKINS, DEFAULT_BACKGROUNDS, currentSkinId, currentWallpaper, currentWallpaperOpacity,
  currentPanelAlpha, applySkin, applyWallpaper, applyWallpaperOpacity, applyPanelAlpha,
  resetAppearance, fileToWallpaper, bootSkin, listBackgrounds
} from './skin.js'

const KIND_LABEL = { symptom: '症状', symptom_group: '症状筛选', pulse: '脉象', summary: '证候', formula: '方剂' }
const KIND_ORDER = ['symptom_group', 'symptom', 'pulse', 'summary', 'formula']
let activeTab = 'inspect'

// ------------------------------------------------------------
// 启动
// ------------------------------------------------------------

async function boot() {
  bootSkin()
  initCanvas()
  wireHooks()
  wireToolbar()
  wireTabs()
  wireKeys()
  wireList()
  wireAppearance()
  window.__devSelect = name => selectNode(name, { center: true })
  window.__devSpot = opts => showSpotDialog(opts || {})   // 给自动化测试用：直接把落点弹窗打开
  window.__devLinkDrop = (from, to, pol) => hooks.onLinkDrop(from, to, pol || 'yes')   // 同上：连到已有节点

  // store 事件 → 界面刷新
  on('model-changed', () => {
    render()
    renderList()
    renderTotals()
    refreshRight()
    updateDirtyBadge()
  })
  on('dirty', n => updateDirtyBadge(n))
  on('sim-updated', () => {
    render()
    if (activeTab === 'sim') renderRightPanel()
  })
  on('layout-changed', () => {})

  await reload()
  pollStatus()
  setInterval(pollStatus, 5000)

  // 关窗口 / 刷新前拦一下：删除也是改动，不能静默丢掉（以前只拦字段改动，纯删除会被无声丢弃）
  window.addEventListener('beforeunload', e => {
    if (!hasChanges()) return
    e.preventDefault()
    e.returnValue = '还有没保存的改动（含删除）'
    return e.returnValue
  })
}

/** 刷新「保存」按钮上的改动数量：含删除与布局，每次重新取元素，不依赖缓存的引用 */
function updateDirtyBadge(n) {
  const p = pendingChanges()
  const count = (typeof n === 'number') ? n : p.count
  const b = document.getElementById('dirty-count')
  if (b) {
    b.textContent = String(count)
    b.style.color = count ? '#c99a4b' : ''
    b.style.opacity = count ? '1' : '.6'
  }
  const btn = document.getElementById('btn-save')
  if (btn) {
    btn.classList.toggle('btn-primary', count > 0)
    btn.title = count > 0 ? (p.label + '（点击保存）') : '没有待保存的改动'
      ? ('预览并写回：当前有 ' + count + ' 个节点改动（Ctrl+S）')
      : '没有待保存的改动（Ctrl+S）'
  }
  const st = document.getElementById('status-left')
  if (st && count) st.textContent = '有 ' + count + ' 个节点改动未保存'
}

async function reload() {
  try {
    const data = await api.getGraph()
    loadGraph(data)
    const missing = allNodes().filter(n => !S.layout.nodes[n.name])
    if (missing.length) {
      const res = autoLayout(allNodes(), S.layout.nodes, { force: false })
      S.layout.nodes = res.nodes
    }
    if (data.layout && data.layout.viewport) {
      S.view = { x: data.layout.viewport.x || 60, y: data.layout.viewport.y || 60, k: data.layout.viewport.k || 1 }
    }
    renderList()
    renderTotals()
    render()
    refreshRight()
    setStatus(`已载入 ${allNodes().length} 个插件`)
    // 保存 / 重新载入后回到上次看的地方；只有第一次来（没存过）才自适应全图
    setTimeout(() => {
      const v = restoreView()
      if (v) setView(v.x, v.y, v.k)
      else fitView(false)
    }, 60)
  } catch (e) {
    toast(e.message, 'err')
  }
}

// ------------------------------------------------------------
// 画布回调
// ------------------------------------------------------------

function wireHooks() {
  hooks.onSelect = names => {
    renderList()
    refreshRight()
    const sel = document.getElementById('status-sel')
    if (sel) {
      sel.textContent = names.length === 0 ? '' : (names.length === 1
        ? `选中：${node(names[0]) ? node(names[0]).title : names[0]}`
        : `选中 ${names.length} 个节点`)
    }
    if (S.focus) render()
  }

  // ------------------------------------------------------------
  // 就地建节点（Blender 式）：双击空白 / 连线拖到空白
  // 双击空白先给一个选择：把已有节点搬过来，或者在这里新建
  // ------------------------------------------------------------
  hooks.onCreateAt = (world, clientX, clientY) => {
    showSpotDialog({ world })
  }

  hooks.onLinkEmptyDrop = (from, world, pol, clientX, clientY) => {
    const src = node(from)
    if (!src) return
    // 和双击空白一样：先搜索，搜不到就回车新建（新建时按 1-4 选类型）
    showSpotDialog({ world, from, pol })
  }

  hooks.onLinkDrop = (from, to, pol) => {
    const t = node(to)
    if (!t) return
    const f = node(from)
    if (from === to) { toast('不能把节点连到自己', 'warn'); return }
    openModal({
      title: '新增依赖条件',
      width: 'min(680px,94vw)',
      body: `<div class="modal-note">
        把「<b>${esc(f ? f.title : from)}</b>」加入「<b>${esc(t.title)}</b>」的依赖条件。
        <br>含义：<b>是</b> = 必须有这个症状；<b>非</b> = 必须没有（用来排除）。
        <br>路径：同一路径内的条件必须<b>全部满足</b>；多条路径之间是 <b>或</b> 的关系。
      </div>
      <div class="form-row"><div class="form-label">极性</div>
        <div class="radio-row">
          <label><input type="radio" name="lp" value="yes" ${pol === 'yes' ? 'checked' : ''}> 是（必须有）</label>
          <label><input type="radio" name="lp" value="no" ${pol === 'no' ? 'checked' : ''}> 非（必须没有）</label>
        </div></div>
      <div class="form-row"><div class="form-label">加入哪条路径（点一行选中，能先看清里面有什么）</div>
        <div id="lp-path">${pathPickerHtml(t)}</div></div>`,
      buttons: [
        { label: '取消', onClick: c => c() },
        {
          label: '添加', kind: 'primary', onClick: (c, body) => {
            const picked = body.querySelector('input[name=lp-path]:checked')
            if (!picked) { toast('先选一条路径', 'warn'); return }
            const p = body.querySelector('input[name=lp]:checked').value
            if (picked.value === 'new') addCond(to, from, p, node(to).needs.length)
            else addCond(to, from, p, Number(picked.value))
            c()
          }
        }
      ]
    })
  }

  hooks.onContext = (name, x, y) => showContextMenu(name, x, y)
  hooks.onEdgeSelect = edge => {
    activeTab = 'inspect'
    setTab('inspect')
    if (inspector.renderEdgeInspector) inspector.renderEdgeInspector(document.getElementById('tab-inspect'), edge)
  }
}

/** 一条路径里的条件 chip（是 / 非） */
function condChipsHtml(list) {
  if (!list || !list.length) return '<span class="tiny dim">（这条路径还没有条件；空路径会被当成「永远成立」，保存时会被拦）</span>'
  return list.map(c => {
    const n = node(c.ref)
    const ttl = n ? (n.title || c.ref) : c.ref
    return `<span class="cond-chip${c.pol === 'no' ? ' neg' : ''}" title="${esc(c.ref)}">${c.pol === 'no' ? '非·' : ''}${esc(ttl)}</span>`
  }).join('')
}

/** 路径选择器：每条路径先列出它包含的条件，选中一行才算选好 */
function pathPickerHtml(t) {
  const paths = t.needs.length ? t.needs : [[]]
  const rows = paths.map((p, i) => `
    <label class="path-opt">
      <input type="radio" name="lp-path" value="${i}">
      <span class="path-opt-body">
        <span class="path-opt-head"><b>路径 ${i + 1}</b>
          <span class="tiny dim">现有 ${p.length} 个条件 · 本路径内全部满足</span></span>
        <span class="row-wrap path-opt-conds">${condChipsHtml(p)}</span>
      </span>
    </label>`).join('')
  return rows + `
    <label class="path-opt path-opt-new">
      <input type="radio" name="lp-path" value="new">
      <span class="path-opt-body">
        <span class="path-opt-head"><b>＋ 新建一条路径</b>
          <span class="tiny dim">和上面几条是「或」的关系</span></span>
      </span>
    </label>`
}
function addCond(target, ref, pol, pathIndex) {
  const t = node(target)
  if (!t) return
  // 去重只看「要加进去的那一条路径」：
  // 同一个节点可以出现在多条路径里（重复引用是允许的），只有「同一条路径里放两条一模一样的」才不行
  const pi = (pathIndex === null || pathIndex === undefined)
    ? Math.max(0, t.needs.length - 1)
    : Number(pathIndex)
  const samePath = t.needs[pi] || []
  if (samePath.some(c => c.ref === ref)) {
    toast(`路径 ${pi + 1} 里已经有这个条件了 —— 换一条路径（或新建路径）就能重复引用`, 'warn', 5500)
    return
  }
  addCondition(target, ref, pol, pathIndex)
  toast(`已添加条件：${node(ref) ? node(ref).title : ref} ${pol === 'no' ? '（非）' : '（是）'} → 路径 ${pi + 1}`, 'ok')
}

// ------------------------------------------------------------
// 工具栏
// ------------------------------------------------------------

function wireToolbar() {
  const $ = id => document.getElementById(id)

  $('btn-reload').addEventListener('click', async () => {
    const p = pendingChanges()
    if (p.count || p.layout) {
      const ok = await confirmDialog({
        title: '放弃未保存的改动？',
        message: `当前还有 <b>${p.label}</b> 没写回磁盘`
          + (p.deleted ? `<br>其中 <b>${p.deleted}</b> 个节点已被删除，但文件还在磁盘上 —— 重新载入会把它们<b>恢复回来</b>。` : '')
          + '<br>「重新载入」会丢弃这些改动，从磁盘重新读取。',
        okLabel: '丢弃并重新载入', kind: 'danger'
      })
      if (!ok) return
    }
    await reload()
    toast('已从磁盘重新载入', 'ok')
  })

  $('btn-new').addEventListener('click', showNewNodeDialog)
  $('btn-layout-all').addEventListener('click', () => {
    const ok = confirmDialog({
      title: '重新自动布局',
      message: '按「症状 → 证候 → 方剂」分层重排全部节点，你手动摆好的位置会被覆盖（保存后才会写入磁盘）。',
      okLabel: '重新布局'
    }).then(v => {
      if (!v) return
      const res = autoLayout(allNodes(), {}, { force: true })
      S.layout.nodes = res.nodes
      S.layoutDirty = true
      render()
      setTimeout(() => fitView(false), 40)
      toast('已重新布局，记得保存', 'ok')
    })
  })
  $('btn-save').addEventListener('click', doSave)

  $('btn-zoom-in').addEventListener('click', () => zoomBy(1.15))
  $('btn-zoom-out').addEventListener('click', () => zoomBy(1 / 1.15))
  $('btn-fit').addEventListener('click', () => fitView(S.focus))

  $('chk-focus').addEventListener('change', e => { S.focus = e.target.checked; render() })
  $('focus-depth').addEventListener('change', e => { S.focusDepth = Math.max(1, Math.min(6, Number(e.target.value) || 2)); render() })
  $('chk-sim').addEventListener('change', e => { S.simColor = e.target.checked; render() })
  $('chk-edges').addEventListener('change', e => {
    S.showEdges = e.target.checked
    const g = document.getElementById('layer-edges')
    if (g) g.style.display = S.showEdges ? '' : 'none'
  })
  $('chk-arrows').addEventListener('change', e => { S.showArrows = e.target.checked; render() })
  $('chk-only-issues').addEventListener('change', e => { S.onlyIssues = e.target.checked; render() })
}

function renderTotals() {
  const st = S.stats || {}
  const p = pendingChanges()
  const host = document.getElementById('topstats')
  if (!host) return
  host.innerHTML = `
    <span class="mono">共 ${st.total || 0}</span>
    <span class="mono">症状 ${(st.byKind && st.byKind.symptom) || 0}</span>
        <span class="mono">症状筛选 ${(st.byKind && st.byKind.symptom_group) || 0}</span>
    <span class="mono">脉象 ${(st.byKind && st.byKind.pulse) || 0}</span>
    <span class="mono">证候 ${(st.byKind && st.byKind.summary) || 0}</span>
    <span class="mono">方剂 ${(st.byKind && st.byKind.formula) || 0}</span>
    <span class="mono">引用 ${st.refs || 0}</span>
    <span class="mono">OR ${st.orNodes || 0}</span>
    ${(st.dangling && st.dangling.length) ? `<span class="mono" style="color:#d1685c">悬空 ${st.dangling.length}</span>` : ''}
    ${(st.orphans && st.orphans.length) ? `<span class="mono" style="color:#c99a4b">未被引用 ${st.orphans.length}</span>` : ''}
    ${p.count ? `<span class="mono" style="color:#c99a4b">待保存 ${p.label}</span>` : ''}`
}

async function pollStatus() {
  const p = document.getElementById('main-status')
  if (!p) return
  try {
    const s = await api.getStatus()
    if (s.main && s.main.running) {
      p.className = 'pill pill-ok'
      p.textContent = `主服务运行中（${s.main.plugins || '?'} 插件）`
      p.title = '保存后会自动通知它热重载插件'
    } else {
      p.className = 'pill pill-off'
      p.textContent = '主服务未运行'
      p.title = '启动 dist\\启动中医辨证.bat 或 node server.js 后，保存仍会自动热重载'
    }
  } catch (e) {
    p.className = 'pill pill-off'
    p.textContent = '状态未知'
  }
}

// ------------------------------------------------------------
// 节点清单
// ------------------------------------------------------------

function wireList() {
  const search = document.getElementById('search')
  search.addEventListener('input', () => {
    S.search = search.value.trim()
    renderList()
    render()
  })
}

function renderKindFilters() {
  const host = document.getElementById('kind-filters')
  if (!host) return
  const st = S.stats || {}
  host.innerHTML = KIND_ORDER.map(k => `
    <button class="seg ${S.kindFilter.has(k) ? 'active' : ''}" data-kind="${k}">
      ${KIND_LABEL[k]} <span class="seg-n">${(st.byKind && st.byKind[k]) || 0}</span>
    </button>`).join('')
  host.querySelectorAll('.seg').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.kind
    if (S.kindFilter.has(k)) S.kindFilter.delete(k); else S.kindFilter.add(k)
    renderKindFilters()
    renderList()
    render()
  }))
}

function renderList() {
  renderKindFilters()
  const host = document.getElementById('node-list')
  if (!host) return
  const q = S.search.toLowerCase()
  const items = allNodes().filter(n => {
    if (S.kindFilter.size && !S.kindFilter.has(n.kind)) return false
    if (!q) return true
    return (n.title || '').toLowerCase().includes(q) || n.name.includes(q) ||
      (n.trigger || []).some(k => k.toLowerCase().includes(q))
  })

  host.innerHTML = items.map(n => {
    const badges = []
    if (n.needs.length > 1) badges.push(n.needs.length + '路径')
    else if (n.needs.length === 1) badges.push(n.needs[0].length + '条件')
    if (n.trigger && n.trigger.length) badges.push(n.trigger.length + '词')
    const dirty = n.created ? '新建' : (n.renamedFrom ? '改名' : '')
    return `<div class="node-item kind-${n.kind} ${S.sel.has(n.name) ? 'active' : ''}" data-name="${esc(n.name)}">
      <span class="dot"></span>
      <span class="ni-title">${esc(n.title)}</span>
      <span class="ni-name">${esc(n.name)}</span>
      <span class="ni-badges">
        ${dirty ? `<span class="mini-badge">${dirty}</span>` : ''}
        ${badges.slice(0, 2).map(b => `<span class="mini-badge">${esc(b)}</span>`).join('')}
      </span>
    </div>`
  }).join('')

  host.querySelectorAll('.node-item').forEach(it => it.addEventListener('click', () => {
    selectNode(it.dataset.name, { center: true })
  }))

  const lc = document.getElementById('list-count')
  if (lc) lc.textContent = items.length + ' / ' + allNodes().length
}

function selectNode(name, opts) {
  if (!node(name)) return
  S.sel = new Set([name])
  S.selEdge = null
  if (opts && opts.center) centerOn(name)
  if (opts && opts.focus && !S.focus) {
    S.focus = true
    const c = document.getElementById('chk-focus')
    if (c) c.checked = true
  }
  setTab('inspect')
  render()
  renderList()
  refreshRight()
}

// ------------------------------------------------------------
// 右侧面板
// ------------------------------------------------------------

function wireTabs() {
  document.querySelectorAll('#tabs .tab').forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)))
}

function setTab(name) {
  activeTab = name
  document.querySelectorAll('#tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name))
  document.querySelectorAll('.tab-body').forEach(b => b.classList.toggle('hidden', b.id !== 'tab-' + name))
  renderRightPanel()
}

function renderRightPanel() {
  const c = document.getElementById('tab-' + activeTab)
  if (!c) return
  if (activeTab === 'inspect' && inspector.renderInspector) inspector.renderInspector(c)
  if (activeTab === 'sim' && panels.renderSimPanel) panels.renderSimPanel(c)
  if (activeTab === 'chain' && panels.renderChainPanel) panels.renderChainPanel(c)
  if (activeTab === 'walk' && panels.renderWalkPanel) panels.renderWalkPanel(c)
}

/** 数据变化后只刷新「检视器」；模拟面板保留用户勾选状态 */
function refreshRight() {
  if (activeTab === 'inspect') renderRightPanel()
}

// ------------------------------------------------------------
// 快捷键
// ------------------------------------------------------------

function wireKeys() {
  window.addEventListener('keydown', async e => {
    const typing = /^(input|textarea|select)$/i.test((e.target.tagName || '')) || e.target.isContentEditable
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); return }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) { if (redo()) toast('已重做', 'ok') } else if (undo()) toast('已撤销', 'ok')
      render(); renderList(); refreshRight()
      return
    }
    if (typing) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (S.sel.size) { e.preventDefault(); await deleteSelected() }
      return
    }
    if (e.key.toLowerCase() === 'f') { fitView(S.focus); return }
    if (e.key === 'Escape') {
      S.sel = new Set(); S.selEdge = null; render(); renderList(); refreshRight()
    }
  })
}

async function deleteSelected() {
  const names = [...S.sel].filter(n => node(n))
  if (!names.length) return
  const lines = names.map(n => {
    const u = usersOf(n)
    return `${node(n).title}（${n}）${u.length ? ` —— 被 ${u.length} 处引用：${u.slice(0, 4).map(x => node(x.node).title).join('、')}${u.length > 4 ? '…' : ''}` : ' —— 没有节点引用它'}`
  }).join('<br>')
  const ok = await confirmDialog({
    title: `删除 ${names.length} 个节点`,
    message: `${lines}<br><br>删除会移除对应插件文件，并<b>连带</b>从引用它的方剂/证候里移除相关条件（服务端同步改写，且有 diff 预览与备份）。`,
    okLabel: '删除', kind: 'danger'
  })
  if (!ok) return
  for (const n of names) deleteNode(n)
  toast(`已删除 ${names.length} 个节点（保存后才写回磁盘）`, 'ok')
  render(); renderList(); refreshRight()
}

// ------------------------------------------------------------
// 右键菜单
// ------------------------------------------------------------

function showContextMenu(name, x, y) {
  const n = node(name)
  if (!n) return
  const host = document.getElementById('ctxmenu')
  const simv = S.simInput[name]
  host.innerHTML = `
    <div class="ctxitem" data-act="select">选中并居中</div>
    <div class="ctxitem" data-act="focus">以此为中心聚焦（${S.focusDepth} 跳）</div>
    <div class="ctxsep"></div>
    ${n.isLeaf ? `
      <div class="ctxitem" data-act="sim-yes">模拟中设为「有」${simv === 'yes' ? ' ✓' : ''}</div>
      <div class="ctxitem" data-act="sim-no">模拟中设为「没有」${simv === 'no' ? ' ✓' : ''}</div>
      <div class="ctxitem" data-act="sim-clear">模拟中设为「未知」</div>
      <div class="ctxsep"></div>` : ''}
    <div class="ctxitem" data-act="chain">看它的条文依赖树</div>
    <div class="ctxitem" data-act="users">看谁依赖它（${usersOf(name).length}）</div>
    <div class="ctxsep"></div>
    <div class="ctxitem" data-act="rename">重命名…</div>
    <div class="ctxitem" data-act="source">查看源码</div>
    <div class="ctxitem" data-act="copy">复制 name</div>
    <div class="ctxsep"></div>
    <div class="ctxitem" data-act="delete" style="color:#d1685c">删除该节点…</div>`
  host.style.left = Math.min(x, window.innerWidth - 200) + 'px'
  host.style.top = Math.min(y, window.innerHeight - 260) + 'px'
  host.classList.remove('hidden')

  const close = () => host.classList.add('hidden')
  const onDoc = ev => { if (!host.contains(ev.target)) { close(); document.removeEventListener('mousedown', onDoc) } }
  setTimeout(() => document.addEventListener('mousedown', onDoc), 0)

  host.querySelectorAll('.ctxitem').forEach(it => it.addEventListener('click', async () => {
    const act = it.dataset.act
    close()
    if (act === 'select') selectNode(name, { center: true })
    if (act === 'focus') { S.focus = true; const c = document.getElementById('chk-focus'); if (c) c.checked = true; S.sel = new Set([name]); render() }
    if (act === 'sim-yes' || act === 'sim-no' || act === 'sim-clear') {
      if (act === 'sim-clear') delete S.simInput[name]
      else S.simInput[name] = act === 'sim-yes' ? 'yes' : 'no'
      await runSim()
    }
    if (act === 'chain') { S.sel = new Set([name]); setTab('chain') }
    if (act === 'users') { S.sel = new Set([name]); setTab('inspect') }
    if (act === 'rename') doRename(name)
    if (act === 'source') doShowSource(name)
    if (act === 'copy') { navigator.clipboard.writeText(name); toast('已复制 ' + name, 'ok') }
    if (act === 'delete') { S.sel = new Set([name]); deleteSelected() }
  }))
}

async function runSim() {
  try {
    S.sim = await api.postSimulate(S.simInput)
    emit('sim-updated')
  } catch (e) {
    toast('模拟失败：' + e.message, 'err')
  }
}

async function doRename(name) {
  const to = await promptDialog({
    title: '重命名节点',
    label: `把 ${name} 改成（只允许小写字母/数字/下划线）`,
    value: name,
    validate: v => {
      if (!/^[a-z][a-z0-9_]*$/.test(v)) return '格式不合法：小写字母开头，只能含小写字母、数字、下划线'
      if (v !== name && node(v)) return '已有同名节点'
      return null
    }
  })
  if (!to || to === name) return
  const users = usersOf(name)
  if (users.length) {
    const ok = await confirmDialog({
      title: '改名会影响引用',
      message: `有 <b>${users.length}</b> 处引用了 <b>${name}</b>（${users.slice(0, 6).map(u => node(u.node).title).join('、')}${users.length > 6 ? '…' : ''}）。<br>保存时服务端会把这些引用<b>只替换字符串</b>（注释与排版会保留），同时文件会改名为 <code>${to}.js</code>。`,
      okLabel: '继续改名'
    })
    if (!ok) return
  }
  renameNode(name, to)
  toast(`已改名：${name} → ${to}`, 'ok')
  centerOn(to)
  render(); renderList(); refreshRight()
}

async function doShowSource(name) {
  try {
    const r = await api.getSource(name)
    if (!r.ok) { toast(r.error || '读取失败', 'err'); return }
    showSourceDialog(r.file + '　（' + name + '）', r.source)
  } catch (e) { toast(e.message, 'err') }
}

// ------------------------------------------------------------
// 双击空白处的「放置点」：把已有节点搬过来，或在这里新建
// ------------------------------------------------------------
// 起因：节点多了以后，想编辑某个远处的节点，得先在一大片图里找到它、再拖过来。
// 现在双击空白就能搜到它、直接落到光标位置。
//
// 注意：这里搬的只是**画布坐标**（S.layout.nodes），不改插件文件内容；
// 布局要落盘还是走原来的 Ctrl+S。
function showSpotDialog(opts) {
  const o = opts || {}
  const world = o.world || { x: 0, y: 0 }
  const fromNode = o.from ? node(o.from) : null        // 从某个节点拖出来的连线
  const pol = o.pol || 'yes'
  const LIMIT = 40

  const m = openModal({
    title: fromNode ? '连到哪个节点？' : '在这个位置…',
    width: 'min(720px,95vw)',
    enter: false,                                       // 回车由搜索框自己处理
    body: `<div class="modal-note">
        ${fromNode
          ? `从「<b>${esc(fromNode.title || o.from)}</b>」拖出来的线。搜到已有节点 → 连上并<b>把它搬到这里</b>（${pol === 'no' ? '<b>非</b>' : '<b>是</b>'}）；搜不到就直接输入名字按回车 → 新建并连上。`
          : `把一个已有节点<b>搬到这里</b>，或者直接输入新名字按回车<b>新建</b>。`}
      </div>
      <div class="form-row"><div class="form-label">搜索（名字 / 触发词都行）· 回车 = 用第一个</div>
        <input class="input" id="sp-q" placeholder="输入关键词，或直接输入新节点的名字后回车" autocomplete="off"></div>
      <div class="hint" id="sp-hint"></div>
      <div class="node-list" id="sp-list" style="max-height:min(46vh,380px);overflow:auto;margin-top:6px"></div>
      <div id="sp-create" class="hidden" style="margin-top:10px">
        <div class="hint" id="sp-create-hint"></div>
        <div class="radio-row" id="sp-kinds" style="margin-top:8px">
          <button class="btn btn-ghost" data-kind="symptom"><b>1</b> 症状</button>
          <button class="btn btn-ghost" data-kind="pulse"><b>2</b> 脉象</button>
          <button class="btn btn-ghost" data-kind="summary"><b>3</b> 证候</button>
          <button class="btn btn-ghost" data-kind="formula"><b>4</b> 方剂</button>
        </div>
      </div>`,
    buttons: [{ label: '关闭', onClick: c => c() }],
    hint: '↑↓ 挑结果 · Enter 用选中的 · 搜不到回车改新建'
  })

  const q = m.body.querySelector('#sp-q')
  const list = m.body.querySelector('#sp-list')
  const hint = m.body.querySelector('#sp-hint')
  const createBox = m.body.querySelector('#sp-create')
  const createHint = m.body.querySelector('#sp-create-hint')
  const kinds = m.body.querySelector('#sp-kinds')
  let shown = []
  let createMode = false
  let activeIndex = 0

  const paintList = () => {
    const key = q.value.trim().toLowerCase()
    const all = allNodes().filter(n => {
      if (!key) return true
      return (n.title || '').toLowerCase().includes(key) ||
        (n.name || '').toLowerCase().includes(key) ||
        (n.trigger || []).some(k => k.toLowerCase().includes(key))
    })
    // 有关键词时按「标题完全相等 → 标题开头 → 其余」排，方便回车选中第一个
    if (key) {
      const score = n => {
        const t = (n.title || '').toLowerCase()
        if (t === key) return 0
        if (t.startsWith(key)) return 1
        if (t.includes(key)) return 2
        return 3
      }
      all.sort((a, b) => score(a) - score(b) || String(a.title).localeCompare(String(b.title), 'zh'))
    }
    shown = all.slice(0, LIMIT)
    if (activeIndex >= shown.length) activeIndex = shown.length ? 0 : -1
    paintItems()
    hint.textContent = all.length > LIMIT
      ? `匹配 ${all.length} 个，只显示前 ${LIMIT} 个 —— 再输点关键词缩小范围`
      : (all.length ? `匹配 ${all.length} 个` : '')

    // 搜不到东西时，直接把「新建」面板亮出来
    if (key && !all.length) openCreateMode()
    else if (all.length && createMode) closeCreateMode()
  }

  /** 只重画高亮，不重建整个列表（上下键移动时才不会闪） */
  const paintItems = () => {
    list.innerHTML = shown.map((n, i) => {
      const badge = []
      if (n.needs.length > 1) badge.push(n.needs.length + '路径')
      else if (n.needs.length === 1) badge.push(n.needs[0].length + '条件')
      if (n.trigger && n.trigger.length) badge.push(n.trigger.length + '词')
      return `<div class="node-item kind-${n.kind} ${i === activeIndex ? 'active' : ''}" data-name="${esc(n.name)}" data-i="${i}">
        <span class="dot"></span>
        <span class="ni-title">${esc(n.title)}</span>
        <span class="ni-name">${esc(n.name)}</span>
        <span class="ni-badges">
          <span class="mini-badge">${esc(KIND_LABEL[n.kind] || n.kind)}</span>
          ${badge.slice(0, 2).map(b => `<span class="mini-badge">${esc(b)}</span>`).join('')}
        </span>
      </div>`
    }).join('') || '<div class="hint" style="padding:8px 6px">没有匹配的节点 —— 直接按回车新建</div>'
    list.querySelectorAll('.node-item').forEach(it => {
      it.addEventListener('click', () => pick(it.dataset.name))
      it.addEventListener('mouseenter', () => {
        activeIndex = Number(it.dataset.i)
        list.querySelectorAll('.node-item').forEach(x => x.classList.remove('active'))
        it.classList.add('active')
      })
    })
    const act = list.querySelector('.node-item.active')
    if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' })
  }

  const moveActive = delta => {
    if (!shown.length) return
    activeIndex = (activeIndex + delta + shown.length) % shown.length
    paintItems()
  }

  const openCreateMode = () => {
    const name = q.value.trim()
    if (!name) return
    createMode = true
    createBox.classList.remove('hidden')
    createHint.innerHTML = `没找到「<b>${esc(name)}</b>」。建一个：<b>1</b> 症状 · <b>2</b> 脉象 · <b>3</b> 证候 · <b>4</b> 方剂（或点按钮）`
  }
  const closeCreateMode = () => {
    createMode = false
    createBox.classList.add('hidden')
  }

  const pick = name => {
    const n = node(name)
    if (!n) return
    m.close()
    if (fromNode) {                                  // 拖线模式：连上，并且把目标节点搬到这里
      if (name === o.from) { toast('不能把节点连到自己', 'warn'); return }
      const finish = pathIndex => {
        addCondition(name, o.from, pol, pathIndex)
        // 线是从世界坐标 world 拖出来的：目标节点如果不在那儿，就顺势搬过来，
        // 不然会留下一条跨半个画布的长线（双击能搬，拉线确认也该能搬）
        if (world) {
          S.layout.nodes[name] = { x: Math.round(world.x), y: Math.round(world.y) }
          S.layoutDirty = true
        }
        S.sel = new Set([name])
        S.selEdge = null
        render(); renderList(); refreshRight()
        toast(`已连上（路径 ${pathIndex + 1}），并把「${n.title || name}」搬到这里（未保存）`, 'ok', 5000)
      }
      const paths = n.needs.length || 0
      if (paths > 1) {                               // 多条路径：先看清里面有什么，再决定加到哪条
        openModal({
          title: `「${n.title || name}」有多条路径，加到哪一条？`,
          width: 'min(680px,94vw)',
          body: `<div class="modal-note">
              这个节点有 <b>${paths}</b> 条路径，路径之间是<b>或</b>的关系。
              <br>看下面每条路径里已有哪些条件，再加「<b>${esc(fromNode.title || o.from)}</b>」（${pol === 'no' ? '非' : '是'}）。
              <br>同一路径内的条件必须<b>全部满足</b>，所以放错路径会改变推理结果。
            </div>
            <div class="form-row"><div class="form-label">选一条路径</div>
              <div id="lp-path">${pathPickerHtml(n)}</div></div>`,
          buttons: [
            { label: '取消', onClick: c => c() },
            {
              label: '加到这条', kind: 'primary', onClick: (c, body) => {
                const picked = body.querySelector('input[name=lp-path]:checked')
                if (!picked) { toast('先选一条路径', 'warn'); return }
                c()
                finish(picked.value === 'new' ? n.needs.length : Number(picked.value))
              }
            }
          ]
        })
        return
      }
      finish(0)
      return
    }
    S.layout.nodes[name] = { x: Math.round(world.x), y: Math.round(world.y) }
    S.layoutDirty = true
    S.sel = new Set([name])
    S.selEdge = null
    render()
    refreshRight()
    renderList()
    toast(`已把「${n.title}」搬到这里（只改画布位置，Ctrl+S 才落盘）`, 'ok', 5000)
  }

  const createNode = kind => {
    const name = q.value.trim()
    if (!name) { toast('先输入名字', 'warn'); return }
    if (!isValidNodeName(name)) { toast(`名字不合法：不超过 ${NAME_MAX} 字，不能含 \\ / : * ? " < > | 和 .`, 'warn', 6000); return }
    if (node(name)) { toast('已存在同名节点：' + name, 'warn'); return }
    m.close()
    S.sel = new Set()
    addNode({ name, kind, trigger: [], ask: '', contraindications: [] })
    if (world) S.layout.nodes[name] = { x: Math.round(world.x), y: Math.round(world.y) }
    if (fromNode) addCondition(name, o.from, pol, 0)
    S.sel = new Set([name])
    S.layoutDirty = true
    render(); renderList(); refreshRight()
    if (!world) centerOn(name)
    toast(`已新建 ${KIND_LABEL[kind] || kind}「${name}」` + (fromNode ? ` 并连上 ${fromNode.title || o.from}` : '') + '（未保存）', 'ok', 6000)
  }

  q.addEventListener('input', () => { activeIndex = 0; paintList() })
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') return
    // 上下键在结果里挑（不用鼠标）
    if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); moveActive(1); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); moveActive(-1); return }
    if (e.key === 'PageDown') { e.preventDefault(); e.stopPropagation(); moveActive(8); return }
    if (e.key === 'PageUp') { e.preventDefault(); e.stopPropagation(); moveActive(-8); return }
    if (e.key === 'Enter') {
      e.preventDefault(); e.stopPropagation()
      if (shown.length) pick(shown[Math.max(0, activeIndex)].name)
      else openCreateMode()
      return
    }
    // 搜索框里按 1-4 也能直接建（已进入新建态时）
    if (createMode && /^[1-4]$/.test(e.key)) {
      const map = { 1: 'symptom', 2: 'pulse', 3: 'summary', 4: 'formula' }
      e.preventDefault(); e.stopPropagation()
      createNode(map[e.key])
    }
  })

  kinds.querySelectorAll('button[data-kind]').forEach(b => {
    b.addEventListener('click', () => createNode(b.dataset.kind))
  })

  paintList()
  setTimeout(() => q.focus(), 30)
}

// ------------------------------------------------------------
// 新建节点
// ------------------------------------------------------------

function showNewNodeDialog(opts) {
  const o = opts || {}
  const fromNode = o.from ? node(o.from) : null
  const linkNote = fromNode
    ? `<div class="modal-note" style="border-left-color:#b8412f">
        创建后会立刻连上：<b>${esc(fromNode.title || o.from)}</b> ${o.pol === 'no' ? '（非）' : ''} → 新节点
       </div>`
    : ''
  openModal({
    title: o.world ? '新建节点（就地）' : '新建节点',
    width: 'min(680px,94vw)',
    body: `<div class="modal-note">
      新建的是<b>插件文件</b>：保存时会写入 <code>plugins/&lt;目录&gt;/&lt;名字&gt;.js</code>。
      输入层节点（症状/脉象）靠「触发关键词」被病人描述激活；推论层节点（证候/方剂）靠「依赖条件」成立。
    </div>${linkNote}
    <div class="form-row"><div class="form-label">类型</div>
      <select class="select" id="nn-kind">
        <option value="symptom">症状（输入层，病人能直接说出来的）</option>
        <option value="pulse">脉象（输入层，靠切诊/反问确认）</option>
        <option value="summary">证候（推论层）</option>
        <option value="formula">方剂（推论层）</option>
      </select></div>
    <div class="form-row"><div class="form-label">名字（中文，同时也是文件名）</div>
      <input class="input" id="nn-name" placeholder="如 头痛剧烈"></div>
    <div class="form-row" id="nn-trigger-row"><div class="form-label">触发关键词（用逗号或空格分隔，可留空后补）</div>
      <input class="input" id="nn-trigger" placeholder="如 头痛, 头疼, 头很痛"></div>
    <div class="form-row" id="nn-ask-row"><div class="form-label">反问话术（医生问病人的原话，可留空）</div>
      <input class="input" id="nn-ask" placeholder="如 是不是头痛得很厉害、像要裂开一样？"></div>
    <div class="form-row" id="nn-contra-row" style="display:none"><div class="form-label">禁忌/注意事项（逗号分隔）</div>
      <input class="input" id="nn-contra" placeholder="如 表实无汗者主之, 服药取微汗"></div>
    <div class="err hidden" id="nn-err"></div>`,
    buttons: [
      { label: '取消', onClick: c => c() },
      {
        label: '创建', kind: 'primary', onClick: (c, body) => {
          const kind = body.querySelector('#nn-kind').value
          const name = body.querySelector('#nn-name').value.trim()
          const err = body.querySelector('#nn-err')
          const fail = m => { err.textContent = m; err.classList.remove('hidden') }
          if (!name) return fail('请填写名字（中文即可）')
          if (!isValidNodeName(name)) return fail(`名字不合法：不超过 ${NAME_MAX} 字，不能含 \\ / : * ? " < > | 和 .`)
          if (node(name)) return fail('已存在同名节点：' + name)
          const split = v => v.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean)
          const spec = {
            name, kind,
            trigger: split(body.querySelector('#nn-trigger').value),
            ask: body.querySelector('#nn-ask').value.trim(),
            contraindications: split(body.querySelector('#nn-contra').value)
          }
          const isLeaf = kind === 'symptom' || kind === 'symptom_group' || kind === 'pulse'
          if (isLeaf && !spec.trigger.length) {
            // 允许，但提醒
            toast('注意：没有触发关键词的症状只能靠反问确认', 'warn')
          }
          S.sel = new Set()
          addNode(spec)
          if (o.world) S.layout.nodes[name] = { x: Math.round(o.world.x), y: Math.round(o.world.y) }
          if (fromNode) addCondition(name, o.from, o.pol || 'yes', 0)
          c()
          S.sel = new Set([name])
          S.layoutDirty = true
          render(); renderList(); refreshRight()
          if (!o.world) centerOn(name)
          if (fromNode) {
            toast(`已创建 ${name} 并连上：${fromNode.title || o.from}${o.pol === 'no' ? '（非）' : ''} → ${name}`, 'ok', 7000)
          } else {
            toast(`已创建 ${name}（还没保存）`, 'ok')
          }
        }
      }
    ]
  })

  // 类型联动：显示/隐藏字段
  const kindSel = document.querySelector('#nn-kind')
  if (o.kind) kindSel.value = o.kind
  const sync = () => {
    const k = kindSel.value
    const leaf = k === 'symptom' || k === 'pulse'
    document.querySelector('#nn-trigger-row').style.display = leaf ? '' : 'none'
    document.querySelector('#nn-ask-row').style.display = leaf ? '' : 'none'
    document.querySelector('#nn-contra-row').style.display = leaf ? 'none' : ''
  }
  kindSel.addEventListener('change', sync)
  sync()
}

// ------------------------------------------------------------
// 外观按钮接线（画布的左下角常驻按键提示已经去掉，提示就在画布下方的 hint 里）
// ------------------------------------------------------------
function wireAppearance() {
  const ap = document.getElementById('btn-appearance')
  if (ap) ap.addEventListener('click', openAppearanceDialog)
}

// ------------------------------------------------------------
// 外观：换皮肤 / 换背景图（只改颜色和背景图；节点框、面板框一律不变形）
//   背景图三处来源，和平台完全一样：
//     1. 内置水墨 /p/assets/ink/default/（进仓库）
//     2. platform/data/ink/（自己的图，不进仓库，多大都行）
//     3. 本机上传（存浏览器，不落盘）
// ------------------------------------------------------------
let bgAssets = { defaults: DEFAULT_BACKGROUNDS, user: [] }

function bgChipsHtml() {
  const cur = currentWallpaper()
  const chip = it => `<button class="tag ink-chip ${cur === it.url ? 'active' : ''}" data-bg="${esc(it.url)}" title="${esc(it.url)}">` +
    `<span class="ink-thumb" style="background-image:url('${esc(it.url)}')"></span>${esc(it.label)}</button>`
  const mine = bgAssets.user.length
    ? `<span class="ink-chip-sep">我自己的：</span>` + bgAssets.user.map(chip).join('')
    : `<span class="ink-chip-sep">我自己的：把图片放进 <span class="mono">platform/data/ink/</span> 就能在这里选到（不进 git）</span>`
  return `<button class="tag ink-chip ${cur ? '' : 'active'}" data-bg="">不用背景</button>` +
    bgAssets.defaults.map(chip).join('') + mine
}

function openAppearanceDialog() {
  let body = null

  const render = () => {
    const cur = currentSkinId()
    const wp = currentWallpaper()
    const op = Math.round(currentWallpaperOpacity() * 100)
    const pa = Math.round(currentPanelAlpha() * 100)
    return `<div class="stack">
      <div class="form-row"><div class="form-label">皮肤</div>
        <div class="radio-row">
          ${SKINS.map(s => `<button class="btn btn-sm ${s.id === cur ? 'btn-primary' : ''}" data-skin="${s.id}" title="${esc(s.desc)}">${esc(s.label)}</button>`).join('')}
        </div></div>
      <div class="form-row"><div class="form-label">背景图</div>
        <div class="radio-row ink-chips">${bgChipsHtml()}</div>
        <div class="radio-row" style="margin-top:8px">
          <input type="file" id="ap-file" accept="image/*" style="display:none">
          <button class="btn btn-sm" id="ap-pick">临时上传一张（存本机浏览器）</button>
          ${wp ? '<button class="btn btn-sm btn-ghost" id="ap-clear">去掉背景图</button>' : ''}
        </div></div>
      <div class="form-row"><div class="form-label">背景强度 <span class="mono" id="ap-op-val">${op}%</span></div>
        <input type="range" id="ap-op" min="0" max="100" value="${op}" style="width:100%">
      </div>
      <div class="form-row"><div class="form-label">面板透明度 <span class="mono" id="ap-pa-val">${pa}%</span></div>
        <input type="range" id="ap-pa" min="8" max="100" value="${pa}" style="width:100%">
        <div class="hint" style="margin-top:4px">越低越透（面板/工具条/卡片一起变），看不清字就往右拉；100% = 实心。</div>
      </div>
      <div class="hint">只影响观感：节点/面板的尺寸与圆角不变。设置只存本机浏览器。</div>
    </div>`
  }

  const draw = () => { if (!body) return; body.innerHTML = render(); bind(body) }

  const bind = b => {
    b.querySelectorAll('[data-skin]').forEach(btn => btn.addEventListener('click', () => {
      applySkin(btn.dataset.skin)
      draw()
    }))
    b.querySelectorAll('[data-bg]').forEach(btn => btn.addEventListener('click', () => {
      applyWallpaper(btn.dataset.bg || '')
      draw()
      toast(btn.dataset.bg ? '背景图已换上' : '背景图已去掉', 'ok')
    }))
    const pick = b.querySelector('#ap-pick')
    const file = b.querySelector('#ap-file')
    if (pick && file) {
      pick.addEventListener('click', () => file.click())
      file.addEventListener('change', async () => {
        const f = file.files && file.files[0]
        if (!f) return
        try {
          applyWallpaper(await fileToWallpaper(f))
          draw()
          toast('背景图已换上（只在本机生效）', 'ok')
        } catch (e) { toast(e.message || '换背景图失败', 'err') }
      })
    }
    const clr = b.querySelector('#ap-clear')
    if (clr) clr.addEventListener('click', () => {
      applyWallpaper('')
      draw()
      toast('背景图已去掉', 'ok')
    })
    const op = b.querySelector('#ap-op')
    if (op) op.addEventListener('input', () => {
      applyWallpaperOpacity(Number(op.value) / 100)
      const lab = b.querySelector('#ap-op-val')
      if (lab) lab.textContent = op.value + '%'
    })
    const pa = b.querySelector('#ap-pa')
    if (pa) pa.addEventListener('input', () => {
      applyPanelAlpha(Number(pa.value) / 100)
      const lab = b.querySelector('#ap-pa-val')
      if (lab) lab.textContent = pa.value + '%'
    })
  }

  const m = openModal({
    title: '外观',
    width: 'min(660px,94vw)',
    body: render(),
    buttons: [
      { label: '恢复默认', onClick: (c, b) => { resetAppearance(); bgAssets = { defaults: DEFAULT_BACKGROUNDS, user: bgAssets.user }; draw(); toast('已恢复默认外观', 'ok') } },
      { label: '关闭', kind: 'primary', onClick: c => c() }
    ],
    hint: '点按钮即时生效，不用保存'
  })
  body = m.body
  bind(body)

  // 内置列表上面已经画了；等接口把「我自己的图」拿回来再补一次
  listBackgrounds().then(a => {
    if (!a) return
    bgAssets = { defaults: a.defaults && a.defaults.length ? a.defaults : DEFAULT_BACKGROUNDS, user: a.user || [] }
    draw()
  }).catch(() => {})
}

// ------------------------------------------------------------
// 保存流程
// ------------------------------------------------------------

async function doSave() {
  const payload = buildPayload()
  const total = payload.updated.length + payload.created.length + payload.renamed.length + payload.deleted.length
  if (!total && !S.layoutDirty) { toast('没有需要保存的改动', 'warn'); return }

  let plan
  try {
    plan = await api.postSave(Object.assign({}, payload, { dryRun: true }))
  } catch (e) { toast('预览失败：' + e.message, 'err'); return }

  const fileHtml = (plan.files || []).map(f => {
    const head = f.kind === 'delete'
      ? `<span style="color:#d1685c">删除</span> ${esc(f.relPath)}`
      : f.kind === 'create'
        ? `<span style="color:#7d9a6e">新建</span> ${esc(f.relPath)}`
        : f.kind === 'rename'
          ? `<span style="color:#c99a4b">改名</span> ${esc(f.relPath)} → ${esc(f.toPath)}`
          : `<span class="muted">修改</span> ${esc(f.relPath)}`
    const adds = f.diff.filter(d => d.t === '+').length
    const dels = f.diff.filter(d => d.t === '-').length
    const lines = f.diff.map(d => {
      const cls = d.t === '+' ? 'dl-add' : (d.t === '-' ? 'dl-del' : 'dl-ctx')
      return `<span class="${cls}">${esc(d.t === ' ' ? '  ' + d.s : d.t + ' ' + d.s)}</span>`
    }).join('\n')
    return `<div class="diff-file">
      <div class="diff-file-head"><span>${head}</span><span class="diff-stat">+${adds} −${dels}</span></div>
      ${f.notes && f.notes.length ? `<div class="modal-note" style="padding:6px 10px">${f.notes.map(n => '· ' + esc(n)).join('<br>')}</div>` : ''}
      <pre class="diff">${lines}</pre>
    </div>`
  }).join('')

  const errHtml = (plan.errors || []).length
    ? `<div class="err"><b>发现 ${plan.errors.length} 个问题，已阻止保存：</b><br>${plan.errors.map(e => '· ' + esc(e)).join('<br>')}</div>`
    : ''
  const noteHtml = (plan.notes || []).length
    ? `<div class="warn">${plan.notes.map(n => '· ' + esc(n)).join('<br>')}</div>`
    : ''

  openModal({
    title: plan.ok ? `保存预览：将改动 ${(plan.files || []).length} 个文件` : '保存被阻止',
    width: 'min(980px,94vw)',
    body: `<div class="modal-note">
        下面是<b>真实写盘内容</b>的逐行 diff。未被改动的字段、注释、空行都不会动。
        写盘前会把原文件备份到 <code>dev/.backups/&lt;时间戳&gt;/</code>。
      </div>
      ${errHtml}${noteHtml}
      ${fileHtml || '<div class="result-empty">没有文件需要改动</div>'}`,
    buttons: [
      { label: '取消', onClick: c => c() },
      {
        label: plan.ok ? '确认写回磁盘' : '无法保存',
        kind: 'primary',
        disabled: !plan.ok,
        onClick: async (close) => {
          close()
          try {
            const res = await api.postSave(Object.assign({}, payload, { dryRun: false }))
            if (!res.ok) {
              toast('写入失败：' + (res.errors || []).join('；'), 'err', 9000)
              openModal({ title: '写入后复核发现问题', body: `<div class="err">${(res.errors || []).map(e => esc(e)).join('<br>')}</div>`, buttons: [{ label: '关闭', onClick: c => c() }] })
              return
            }
            // 平台（云平台）模式下医生提交的是草稿：不落盘、等管理员审核
            if (res.submitted) {
              const meta = res.meta || {}
              // 把当前模型当作「已提交」的新基准，避免下次保存重复提交同一批删除/改动
              markSaved()
              toast(`已提交审核：草稿 #${res.draftId}（${meta.fileCount || 0} 个文件 / ${meta.changedLines || 0} 行改动）`, 'ok', 9000)
              toast('管理员通过后才会写入条文库', 'warn', 9000)
              return
            }
            S.layoutDirty = false
            const n = res.written ? res.written.length : 0
            toast(`已写回 ${n} 个文件`, 'ok')
            if (res.reload && res.reload.ok) {
              toast('主服务已热重载插件 ✓', 'ok')
            } else if (res.reload && res.reload.error) {
              toast('主服务未重载：' + res.reload.error + '（重新启动主服务即可）', 'warn', 8000)
            }
            await reload()
          } catch (e) {
            toast('写入失败：' + e.message, 'err', 9000)
          }
        }
      }
    ]
  })
}

// ------------------------------------------------------------
// 状态栏
// ------------------------------------------------------------

function setStatus(text) {
  const s = document.getElementById('status-left')
  if (s) s.textContent = text
}

boot()
