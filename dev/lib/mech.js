'use strict'
// dev/lib/mech.js
// ============================================================
// 因果事件网的存储层（管理员画布 /mech.html 专用）
//
// 和 plugins/*.js 那条线完全隔离：
//   · plugins/  是给推理引擎用的「诊断索引」，写之前要过编译验证
//   · data/mechanism/  是这张机制网自己的数据，纯 JSON，不参与推理
//
// 所以这里的写操作简单得多，但仍然做三件事：
//   1) 落盘前先 normalize（节点/边补齐字段、丢掉悬空边）
//   2) 覆盖前先备份到 dev/.backups/mech/<时间戳>/
//   3) 先写临时文件再 rename，避免写一半断电留下半个 JSON
// ============================================================

const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..')
const MECH_DIR = path.join(ROOT, 'data', 'mechanism')
const GRAPH_FILE = path.join(MECH_DIR, 'graph.json')
const EXAMPLES_DIR = path.join(MECH_DIR, 'examples')
const BACKUP_DIR = path.join(__dirname, '..', '.backups', 'mech')

const KINDS = ['event', 'factor', 'drug', 'formula']
const LOGICS = ['necessary', 'possible', 'promote', 'inhibit', 'treat']

function blankGraph() {
  return { version: 1, updatedAt: '', nodes: [], edges: [], scenarios: [], view: { k: 1, x: 0, y: 0 } }
}

function str(v, max) {
  const s = v === undefined || v === null ? '' : String(v)
  return s.length > (max || 400) ? s.slice(0, max || 400) : s
}

function num(v, dflt) {
  const n = Number(v)
  return Number.isFinite(n) ? n : dflt
}

function strList(v, max) {
  if (!Array.isArray(v)) return []
  const out = []
  for (const x of v) {
    const s = str(x, 60).trim()
    if (s && !out.includes(s) && out.length < (max || 12)) out.push(s)
  }
  return out
}

/**
 * 把外部传进来的东西收敛成合法结构。
 * 宁可静默丢弃一条坏边，也不要在前端渲染出指向虚空的东西。
 */
function normalize(input) {
  const src = input && typeof input === 'object' ? input : {}
  const nodes = []
  const seen = new Set()

  for (const raw of Array.isArray(src.nodes) ? src.nodes : []) {
    if (!raw || typeof raw !== 'object') continue
    const id = str(raw.id, 40).trim()
    if (!id || seen.has(id)) continue
    const title = str(raw.title, 80).trim()
    if (!title) continue
    seen.add(id)

    const kind = KINDS.includes(raw.kind) ? raw.kind : 'event'
    // 状态表：至少要有「常态 / 异常」两个值。第一个永远是常态。
    let states = strList(raw.states)
    if (states.length < 2) states = states.length === 1 ? [states[0], '异常'] : ['常态', '异常']
    const state = states.includes(str(raw.state, 60)) ? str(raw.state, 60) : states[1]

    nodes.push({
      id,
      title,
      kind,
      states,
      state,
      observable: !!raw.observable,
      obsRef: str(raw.obsRef, 60).trim(),
      cost: Math.max(0, num(raw.cost, 0)),
      intervenable: !!raw.intervenable,
      drugRef: str(raw.drugRef, 60).trim(),
      combine: raw.combine === 'or' ? 'or' : 'and',
      note: str(raw.note, 2000),
      x: Math.round(num(raw.x, 0)),
      y: Math.round(num(raw.y, 0))
    })
  }

  const edges = []
  const edgeIds = new Set()
  for (const raw of Array.isArray(src.edges) ? src.edges : []) {
    if (!raw || typeof raw !== 'object') continue
    const from = str(raw.from, 40)
    const to = str(raw.to, 40)
    if (!seen.has(from) || !seen.has(to) || from === to) continue   // 悬空边 / 自环一律丢
    let id = str(raw.id, 40).trim()
    if (!id || edgeIds.has(id)) id = 'e' + (edges.length + 1)
    let n = 2
    while (edgeIds.has(id)) id = 'e' + (edges.length + (n++))
    edgeIds.add(id)
    edges.push({
      id,
      from,
      to,
      logic: LOGICS.includes(raw.logic) ? raw.logic : 'necessary',
      fromState: str(raw.fromState, 60).trim(),
      toState: str(raw.toState, 60).trim(),
      guard: str(raw.guard, 200).trim(),
      // 可计算的禁忌：guardNode 处于 guardState 时，这条边不成立
      guardNode: str(raw.guardNode, 40).trim(),
      guardState: str(raw.guardState, 60).trim(),
      // 主作用 / 副作用（麻黄开毛孔是主作用，伤津是副作用）
      sideEffect: !!raw.sideEffect,
      note: str(raw.note, 2000)
    })
  }

  // ---------- 状态快照 ----------
  // 一个快照 = 一次推演的完整输入（假设 + 观测 + 用药）。
  // 「正常 / 病态 / 药后」就是三个快照，切一下就能看出状态被扭转了。
  const scenarios = []
  for (const raw of Array.isArray(src.scenarios) ? src.scenarios : []) {
    if (!raw || typeof raw !== 'object') continue
    const name = str(raw.name, 40).trim()
    if (!name) continue
    const inject = []
    for (const i of Array.isArray(raw.inject) ? raw.inject : []) {
      const id = str(i && i.id, 40)
      if (!seen.has(id)) continue
      inject.push({ id, state: str(i && i.state, 60).trim() })
    }
    const observe = {}
    const rawObs = raw.observe && typeof raw.observe === 'object' ? raw.observe : {}
    for (const k of Object.keys(rawObs)) {
      if (!seen.has(k)) continue
      const v = String(rawObs[k])
      if (v === 'abnormal' || v === 'normal') observe[k] = v
    }
    const drugs = (Array.isArray(raw.drugs) ? raw.drugs : [])
      .map(d => str(d, 40)).filter(d => seen.has(d))
    scenarios.push({
      id: str(raw.id, 40).trim() || ('s' + (scenarios.length + 1)),
      name, inject, observe, drugs,
      note: str(raw.note, 400)
    })
  }

  const v = src.view && typeof src.view === 'object' ? src.view : {}
  return {
    version: 1,
    name: str(src.name, 80),
    note: str(src.note, 2000),
    updatedAt: str(src.updatedAt, 40),
    updatedBy: str(src.updatedBy, 60),
    nodes,
    edges,
    scenarios,
    view: { k: Math.min(3, Math.max(0.15, num(v.k, 1))), x: num(v.x, 0), y: num(v.y, 0) }
  }
}

function readJson(file) {
  const text = fs.readFileSync(file, 'utf8')
  return JSON.parse(text)
}

/** 读画布。文件不存在 / 坏掉一律返回空白图，不让画布打不开。 */
function load(file) {
  const target = file || GRAPH_FILE
  if (!fs.existsSync(target)) return Object.assign(blankGraph(), { missing: true })
  try {
    return normalize(readJson(target))
  } catch (e) {
    return Object.assign(blankGraph(), { error: '画布文件损坏：' + e.message })
  }
}

/** 示例清单（只看文件名，不解析内容） */
function listExamples() {
  if (!fs.existsSync(EXAMPLES_DIR)) return []
  return fs.readdirSync(EXAMPLES_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      let name = f.replace(/\.json$/, '')
      try { name = readJson(path.join(EXAMPLES_DIR, f)).name || name } catch (_) {}
      return { id: f.replace(/\.json$/, ''), name }
    })
}

function loadExample(id) {
  const key = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '')
  if (!key) throw new Error('缺少示例 id')
  const file = path.join(EXAMPLES_DIR, key + '.json')
  if (!fs.existsSync(file)) throw new Error('示例不存在：' + key)
  return normalize(readJson(file))
}

function stamp() {
  const d = new Date()
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/**
 * 保存。默认覆盖 data/mechanism/graph.json。
 * 覆盖前把旧文件备份一份；旧文件为空/不存在就跳过备份。
 * opts.by   ：谁保存的（开发端不传，平台端传管理员显示名）
 * opts.file ：写到别的文件（测试用，避免动到用户正在画的画布）
 */
function save(input, opts) {
  const g = normalize(input)
  g.updatedAt = new Date().toISOString()
  const by = str(opts && opts.by, 60).trim()
  if (by) g.updatedBy = by

  const target = (opts && opts.file) ? opts.file : GRAPH_FILE
  const targetDir = path.dirname(target)
  if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true })

  let backup = null
  if (fs.existsSync(target)) {
    const old = fs.readFileSync(target, 'utf8')
    if (old.trim().length > 2) {
      const dir = path.join(BACKUP_DIR, stamp())
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'graph.json'), old, 'utf8')
      backup = path.relative(ROOT, dir).replace(/\\/g, '/')
    }
  }

  const body = JSON.stringify(g, null, 2) + '\n'
  const tmp = target + '.tmp'
  fs.writeFileSync(tmp, body, 'utf8')
  fs.renameSync(tmp, target)

  return {
    ok: true,
    savedAt: g.updatedAt,
    savedBy: g.updatedBy,
    counts: counts(g),
    backup,
    file: path.relative(ROOT, target).replace(/\\/g, '/')
  }
}

function counts(g) {
  const byKind = {}
  for (const n of g.nodes) byKind[n.kind] = (byKind[n.kind] || 0) + 1
  return {
    nodes: g.nodes.length,
    edges: g.edges.length,
    byKind,
    observable: g.nodes.filter(n => n.observable).length,
    intervenable: g.nodes.filter(n => n.intervenable).length,
    bare: g.nodes.filter(n => !n.observable && !n.intervenable).length
  }
}

module.exports = {
  ROOT,
  MECH_DIR,
  GRAPH_FILE,
  EXAMPLES_DIR,
  BACKUP_DIR,
  KINDS,
  LOGICS,
  blankGraph,
  normalize,
  load,
  save,
  listExamples,
  loadExample,
  counts
}
