'use strict'
// ============================================================
// dev/public/js/mech-sim.js
// 因果事件网的推演引擎（纯函数，不碰 DOM，可以直接在 Node 里测）
//
// 这张网的节点是「事件 + 状态」，不是布尔值。所以推演要回答三个问题：
//
//   1. 正常生理过程 —— 复位后全是常态；注入一个起因，异常按轮次一层层
//      往下传，轮次就是生理过程的先后顺序（每一轮 = 一步传导）。
//   2. 异常事件引发下游异常 —— 按边上的逻辑传播：
//        必然  源头异常 → 下游一定异常（下游被观测为正常 ⇒ 矛盾）
//        可能  源头异常 → 下游可能异常（不能拿来否掉上游）
//        助推  让下游更重，但不保证出现
//        抑制  把下游压下去，用来解释「该出现的却没出现」
//        干预  药作用在下游，把它推回常态
//   3. 药物干预 —— treat 边把目标推到 toState（默认常态）。药是外力，
//      优先级高于因果推演；但如果上游的因还在，会单独标记「因未除」，
//      提醒你这不是根治。guardNode + guardState 构成可计算的禁忌：
//      条件命中，这条干预直接失效。
//
// ---- 三态（不是布尔）----
//   正常(0) < 可能(1) < 异常(2)
//   「可能」是会传染的：可能的因推不出确定的果，只能推出「可能」。
//   没有这条规则，模型会把猜测当事实——这是整套推演能不能当诊断用的分界。
//
// ---- 轮次为什么要严格 ---
//   每一轮都基于「上一轮结束时的快照」重新算全部节点（Jacobi，不是
//   Gauss-Seidel）。如果边算边更新，一个起因会在同一轮里传到链条尽头，
//   轮次就永远只有 1，也就看不出生理过程的先后顺序了。
// ============================================================

export const STATUS = Object.freeze({ normal: 0, possible: 1, abnormal: 2 })
export const STATUS_LABEL = Object.freeze({ 0: '正常', 1: '可能', 2: '异常' })

const MAX_ROUNDS = 32

function anomalyOf(node) {
  if (!node || !Array.isArray(node.states)) return '异常'
  return node.states.length > 1 ? node.states[1] : '异常'
}
function normalOf(node) {
  return node && Array.isArray(node.states) && node.states.length ? node.states[0] : '常态'
}
/** 这条边的源头状态是否触发它 */
function fromMatches(edge, srcState) {
  if (!edge.fromState) return true
  return edge.fromState === srcState
}
/** 传播强度：源头越确定、边越必然，推出来的结果越确定 */
function strengthOf(edge, srcStatus) {
  if (edge.logic === 'necessary') return srcStatus === STATUS.abnormal ? STATUS.abnormal : STATUS.possible
  return STATUS.possible      // possible / promote 只能推出「可能」
}

/**
 * 核心：从给定的初值出发，跑到不动点。
 *
 * cfg:
 *   inject   [{ id, state }]                  注入的异常（= 提出的假设）
 *   observe  [{ id, value:'abnormal'|'normal'|'unknown' }]   病人的观测
 *   drugs    [id]                             已用的方 / 药
 *   lockObservations  true = 观测锁死当事实；false = 只当种子，会被推演覆盖
 */
export function simulate(graph, cfg) {
  const conf = cfg || {}
  const nodes = (graph && graph.nodes) || []
  const edges = ((graph && graph.edges) || []).filter(e =>
    e && e.from !== e.to)
  const byId = new Map()
  for (const n of nodes) byId.set(n.id, n)

  const out = new Map()
  const inc = new Map()
  for (const n of nodes) { out.set(n.id, []); inc.set(n.id, []) }
  const liveEdges = []
  for (const e of edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue
    liveEdges.push(e)
    out.get(e.from).push(e)
    inc.get(e.to).push(e)
  }

  // ---- 初始状态 ----
  const st = new Map()
  for (const n of nodes) {
    st.set(n.id, { status: STATUS.normal, state: normalOf(n), why: [], locked: false, round: 0 })
  }

  for (const inj of conf.inject || []) {
    const cur = st.get(inj.id)
    const node = byId.get(inj.id)
    if (!cur || !node) continue
    const want = inj.state && node.states.includes(inj.state) ? inj.state : anomalyOf(node)
    cur.status = want === normalOf(node) ? STATUS.normal : STATUS.abnormal
    cur.state = want
    cur.locked = true
    cur.why = [{ kind: 'inject', text: '注入：' + want }]
  }

  for (const ob of conf.observe || []) {
    if (!ob || ob.value === 'unknown') continue
    const cur = st.get(ob.id)
    const node = byId.get(ob.id)
    if (!cur || !node) continue
    if (ob.value === 'abnormal') {
      cur.status = STATUS.abnormal
      cur.state = anomalyOf(node)
      cur.why = [{ kind: 'observe', text: '病人说这个不对' }]
    } else {
      cur.status = STATUS.normal
      cur.state = normalOf(node)
      cur.why = [{ kind: 'observe', text: '病人说这个是正常的' }]
    }
    if (conf.lockObservations) cur.locked = true
  }

  // ---- 用药：方要顺着组成边展开成各味药 ----
  const eff = new Set(conf.drugs || [])
  for (let grew = true; grew;) {
    grew = false
    for (const e of liveEdges) {
      if (!eff.has(e.from) || eff.has(e.to)) continue
      const t = byId.get(e.to)
      if (t && t.kind === 'drug') { eff.add(e.to); grew = true }
    }
  }
  const allBlocked = []

  /** 用一份快照算这一轮的干预（禁忌要看快照里的 guard 节点状态） */
  function treatPlan(view) {
    const active = new Map()
    const blocked = []
    for (const e of liveEdges) {
      if (e.logic !== 'treat' || !eff.has(e.from) || !byId.has(e.to)) continue
      const g = e.guardNode ? view.get(e.guardNode) : null
      if (e.guardState && g && g.state === e.guardState) {
        blocked.push({ edge: e, guardNode: e.guardNode, guardState: e.guardState })
        continue
      }
      const target = byId.get(e.to)
      const toState = e.toState && target.states.includes(e.toState) ? e.toState : normalOf(target)
      const treatStatus = toState === normalOf(target) ? STATUS.normal : STATUS.abnormal
      const prev = active.get(e.to)
      if (!prev || treatStatus < prev.status) {
        active.set(e.to, { edge: e, state: toState, status: treatStatus })
      }
    }
    return { active, blocked }
  }

  /** 在给定快照下，某个节点的支撑情况 */
  function supportOf(node, view) {
    const ins = inc.get(node.id) || []
    const supEdges = ins.filter(e => e.logic !== 'treat' && e.logic !== 'inhibit')
    const inhEdges = ins.filter(e => e.logic === 'inhibit')

    let allFired = supEdges.length > 0
    const fired = []
    for (const e of supEdges) {
      const src = view.get(e.from)
      const ok = !!src && src.status !== STATUS.normal && fromMatches(e, src.state)
      if (ok) fired.push({ edge: e, strength: strengthOf(e, src.status), fromState: src.state })
      else allFired = false
    }

    let status = STATUS.normal
    let state = normalOf(node)
    let why = []
    if (supEdges.length) {
      const use = node.combine === 'and' ? (allFired ? fired : []) : fired
      if (use.length) {
        const pick = node.combine === 'and'
          ? use.reduce((a, b) => (b.strength < a.strength ? b : a))     // ∧ 取最弱
          : use.reduce((a, b) => (b.strength > a.strength ? b : a))     // ∨ 取最强
        status = pick.strength
        state = pick.edge.toState && node.states.includes(pick.edge.toState)
          ? pick.edge.toState
          : anomalyOf(node)
        why = use.map(x => ({
          edgeId: x.edge.id, from: x.edge.from, logic: x.edge.logic, strength: x.strength
        }))
      }
    }

    const inhibitors = inhEdges.filter(e => {
      const src = view.get(e.from)
      return !!src && src.status === STATUS.abnormal && fromMatches(e, src.state)
    })
    if (inhibitors.length && status > STATUS.normal) {
      status = status - 1
      why = why.concat(inhibitors.map(e => ({
        edgeId: e.id, from: e.from, logic: 'inhibit', strength: STATUS.possible
      })))
    }
    return { status, state, why, inhibited: inhibitors.length > 0 }
  }

  function computeNode(node, view, plan) {
    const cur = st.get(node.id)
    if (cur.locked) return null
    const sup = supportOf(node, view)
    const treat = plan.active.get(node.id)

    if (!treat) return { status: sup.status, state: sup.state, why: sup.why }

    // 药是外力，优先级最高：直接把目标设成它要推到的状态。
    // 但如果上游的因还在，就标记「因未除」——静态模型里这代表「治标」，
    // 而不是让药无效（否则任何有起因的病，用药都会显示无效，就废了）。
    return {
      status: treat.status,
      state: treat.state,
      why: [{ edgeId: treat.edge.id, from: treat.edge.from, logic: 'treat', strength: treat.status }],
      treated: true,
      causeRemains: sup.status !== STATUS.normal
    }
  }

  // ---- 跑到不动点 ----
  const rounds = []
  let converged = false
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    // 快照：这一轮所有判断都基于它
    const view = new Map()
    for (const [id, s] of st) view.set(id, { status: s.status, state: s.state })
    const plan = treatPlan(view)
    for (const b of plan.blocked) {
      if (!allBlocked.some(x => x.edgeId === b.edge.id)) {
        allBlocked.push({
          edgeId: b.edge.id, from: b.edge.from, to: b.edge.to,
          drug: (byId.get(b.edge.from) || {}).title || b.edge.from,
          guardNode: b.guardNode, guardState: b.guardState,
          guardTitle: (byId.get(b.guardNode) || {}).title || b.guardNode
        })
      }
    }

    let changed = false
    const added = []
    for (const node of nodes) {
      const cur = st.get(node.id)
      const next = computeNode(node, view, plan)
      if (!next) continue
      const diff = next.status !== cur.status || next.state !== cur.state
      if (next.treated) cur.treated = true
      if (next.causeRemains) cur.causeRemains = true
      if (diff) {
        cur.status = next.status
        cur.state = next.state
        cur.why = next.why
        cur.round = round
        changed = true
        if (next.status !== STATUS.normal) {
          added.push({
            id: node.id, title: node.title, status: next.status, state: next.state,
            why: next.why, treated: !!next.treated
          })
        }
      }
    }
    if (added.length) rounds.push({ round, added })
    if (!changed) { converged = true; break }
  }

  // ---- 整理结果 ----
  const status = {}
  for (const n of nodes) {
    const cur = st.get(n.id)
    status[n.id] = {
      status: cur.status,
      state: cur.state,
      why: cur.why || [],
      round: cur.round,
      locked: !!cur.locked,
      treated: !!cur.treated,
      causeRemains: !!cur.causeRemains
    }
  }

  return {
    status,
    rounds,
    converged,
    blockedTreat: allBlocked,
    activeTreat: [...(treatPlan(new Map([...st].map(([id, s]) => [id, { status: s.status, state: s.state }]))).active.entries())]
      .map(([to, t]) => ({ to, drug: (byId.get(t.edge.from) || {}).title || t.edge.from, state: t.state }))
  }
}

/**
 * 完整分析。
 *
 * 关键决定：矛盾/该问什么，都用「纯推演」——只认注入的假设，不认观测。
 * 因为观测一旦锁死，就永远不会有矛盾（事实总是自洽），
 * 那「必然的果没出现 ⇒ 上游不成立」这条唯一的排除器就白搭了。
 */
export function analyze(graph, cfg) {
  const conf = cfg || {}
  const nodes = (graph && graph.nodes) || []
  const byId = new Map(nodes.map(n => [n.id, n]))
  const observables = nodes.filter(n => n.observable)

  const inject = conf.inject || []
  const observe = conf.observe || []
  const obsMap = new Map()
  for (const o of observe) obsMap.set(o.id, o.value)

  // 纯推演：只有注入的假设会传播，观测不锁定
  const base = simulate(graph, { inject, observe: [], drugs: [], lockObservations: false })

  const observations = observables.map(n => {
    const s = base.status[n.id] || { status: STATUS.normal, state: normalOf(n), why: [], round: 0 }
    const observed = obsMap.get(n.id) || 'unknown'
    let verdict
    if (observed === 'abnormal') {
      verdict = s.status === STATUS.normal ? 'unexplained' : 'agree'
    } else if (observed === 'normal') {
      verdict = s.status === STATUS.abnormal ? 'contradiction' : 'agree'
    } else {
      verdict = s.status === STATUS.abnormal ? 'shouldAsk'
        : s.status === STATUS.possible ? 'maybeAsk' : 'silent'
    }
    return {
      id: n.id, title: n.title, predicted: s.status, observed, verdict,
      state: s.state, round: s.round, why: s.why || []
    }
  })

  const contradictions = observations
    .filter(o => o.verdict === 'contradiction' || o.verdict === 'unexplained')
    .map(o => ({
      id: o.id,
      title: o.title,
      kind: o.verdict,
      message: o.verdict === 'contradiction'
        ? `推论说「${o.title}」一定会异常，病人说是正常的 → 上游那个假设不成立`
        : `病人说「${o.title}」异常，但现有链路一条都推不出来 → 链条缺环节，或者起因找错了`
    }))

  const questions = observations
    .filter(o => o.verdict === 'shouldAsk' || o.verdict === 'maybeAsk')
    .sort((a, b) => b.predicted - a.predicted)
    .map(o => ({
      id: o.id, title: o.title, predicted: o.predicted,
      why: o.predicted === STATUS.abnormal
        ? '按现在的假设它一定会异常，问一句就能验证或推翻整条假设'
        : '按现在的假设它可能会出现，问了能加分'
    }))

  const askedAbnormal = observations.filter(o => o.observed === 'abnormal').map(o => o.id)
  const askedNormal = observations.filter(o => o.observed === 'normal').map(o => o.id)

  // ---- 用药后 ----
  const drugNodes = nodes.filter(n => n.intervenable && (n.kind === 'drug' || n.kind === 'formula'))
  const drugEffects = []
  for (const d of drugNodes) {
    const sim = simulate(graph, { inject, observe: [], drugs: [d.id], lockObservations: false })
    const repaired = []
    const stillAbnormal = []
    const worsened = []
    for (const id of askedAbnormal) {
      const before = base.status[id] ? base.status[id].status : STATUS.normal
      const aft = sim.status[id] ? sim.status[id].status : STATUS.normal
      if (before !== STATUS.normal && aft === STATUS.normal) repaired.push(id)
      else if (aft !== STATUS.normal) stillAbnormal.push(id)
      if (aft > before) worsened.push(id)
    }
    const causeRemains = Object.keys(sim.status).filter(id => sim.status[id].causeRemains)
    drugEffects.push({
      id: d.id, title: d.title,
      applied: sim.activeTreat.length > 0,
      blocked: sim.blockedTreat.map(b => b.guardTitle + '=' + b.guardState),
      repaired, stillAbnormal, worsened, causeRemains,
      score: repaired.length * 2 - stillAbnormal.length - worsened.length * 2 - (sim.blockedTreat.length ? 2 : 0)
    })
  }
  drugEffects.sort((a, b) => b.score - a.score)

  const chosen = (conf.drugs || []).filter(id => byId.has(id))
  let after = null
  if (chosen.length) {
    after = simulate(graph, { inject, observe: [], drugs: chosen, lockObservations: false })
  }

  // ---- 溯因：逐个试「假如起因是它」 ----
  const incCount = new Map(nodes.map(n => [n.id, 0]))
  for (const e of (graph.edges || [])) {
    if (incCount.has(e.to)) incCount.set(e.to, incCount.get(e.to) + 1)
  }
  let pool = nodes.filter(n => incCount.get(n.id) === 0 || n.kind === 'factor')
  if (!pool.length) pool = nodes.slice()

  const candidates = []
  for (const cand of pool) {
    if (obsMap.size === 0) break
    const sim = simulate(graph, { inject: [{ id: cand.id }], observe: [], drugs: [], lockObservations: false })
    let hits = 0
    let contra = 0
    let unexplained = 0
    for (const n of observables) {
      const observed = obsMap.get(n.id) || 'unknown'
      if (observed === 'unknown') continue
      const s = sim.status[n.id] ? sim.status[n.id].status : STATUS.normal
      if (observed === 'abnormal') {
        if (s === STATUS.normal) unexplained += 1
        else hits += 1
      } else if (observed === 'normal') {
        if (s === STATUS.abnormal) contra += 1
        else hits += 1
      }
    }
    if (hits + unexplained + contra === 0) continue
    candidates.push({
      id: cand.id, title: cand.title,
      hits, contradictions: contra, unexplained,
      score: hits * 2 - contra * 3 - unexplained
    })
  }
  candidates.sort((a, b) => b.score - a.score)

  return {
    base,
    after,
    observations,
    contradictions,
    questions,
    candidates,
    drugEffects,
    rounds: base.rounds,
    converged: base.converged,
    blockedTreat: base.blockedTreat,
    askedAbnormal,
    askedNormal
  }
}

export default { STATUS, STATUS_LABEL, simulate, analyze }
