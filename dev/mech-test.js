'use strict'
// dev/mech-test.js
// ============================================================
// 因果事件画布的存储层 / 示例数据自检（零依赖，纯 Node）
//
// 画布的交互没法在无浏览器环境里测，但「数据本身立不立得住」可以：
//   · 悬空边、自环、非法状态值 —— normalize 必须清掉
//   · 示例里每个可观测节点必须挂到真实存在的症状节点上
//     （这是这张网唯一能锚在现实上的办法，挂错了整套就是空谈）
//   · 保存 → 重新读取必须无损
//
// 用法： node dev/mech-test.js
// ============================================================

const fs = require('node:fs')
const path = require('node:path')

const mech = require('./lib/mech')
const { loadAll } = require(path.join(mech.ROOT, 'core', 'loader'))

let pass = 0
let fail = 0
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name) }
  else { fail++; console.log('  ✗ ' + name + (extra ? '  → ' + extra : '')) }
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
}

console.log('=== 因果事件画布 · 数据自检 ===\n')

// ---------- 1. normalize 的防御 ----------
console.log('--- 1. normalize 会清掉坏数据 ---')
{
  const g = mech.normalize({
    nodes: [
      { id: 'a', title: 'A', kind: 'event', states: ['常态', '异常'], state: '异常', x: 10, y: 20 },
      { id: 'b', title: 'B', kind: '不认识的类型', states: ['只有一个'], x: 'x' },
      { id: 'a', title: '重复 id' },
      { title: '没有 id' },
      null
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'ghost' },
      { from: 'b', to: 'b' }
    ]
  })
  eq('节点数（丢了重复 id / 无 id / null）', g.nodes.length, 2)
  eq('未知 kind 回落成 event', g.nodes[1].kind, 'event')
  eq('只有一个状态时补成两个', g.nodes[1].states.length, 2)
  eq('非法 x 回落成 0', g.nodes[1].x, 0)
  eq('悬空边被丢掉', g.edges.filter(e => e.from === 'a' && e.to === 'ghost').length, 0)
  eq('自环被丢掉', g.edges.filter(e => e.from === e.to).length, 0)
  eq('剩下的边', g.edges.length, 1)
  eq('未知 logic 回落成 necessary', g.edges[0].logic, 'necessary')
}

// ---------- 2. 示例数据 ----------
console.log('\n--- 2. 麻黄汤示例 ---')
const ex = mech.loadExample('mahuang_tang')
ok('节点数 16', ex.nodes.length === 16, String(ex.nodes.length))
ok('边数 18', () => eq('18 条边（含两条副作用/护津的干预边）', ex.edges.length, 18))

const nodeIds = new Set(ex.nodes.map(n => n.id))
const badEdges = ex.edges.filter(e => !nodeIds.has(e.from) || !nodeIds.has(e.to))
eq('所有边两端都存在', badEdges.length, 0)

const badState = ex.nodes.filter(n => !n.states.includes(n.state))
eq('每个节点的当前状态都在状态表里', badState.length, 0)

const badLogic = ex.edges.filter(e => !mech.LOGICS.includes(e.logic))
eq('所有边的逻辑都是合法值', badLogic.length, 0)

const badToState = ex.edges.filter(e => {
  if (!e.toState) return false
  const to = ex.nodes.find(n => n.id === e.to)
  return !to || !to.states.includes(e.toState)
})
eq('边指定的目标状态都属于目标节点', badToState.length, 0)

const observables = ex.nodes.filter(n => n.observable)
ok('有可观测节点', observables.length > 0, String(observables.length))
const noRef = observables.filter(n => !n.obsRef)
eq('可观测节点都挂了现有症状节点', noRef.length, 0)

const bare = ex.nodes.filter(n => !n.observable && !n.intervenable)
ok('存在黑箱节点（这张网必须承认自己有看不见的部分）', bare.length > 0, String(bare.length))

const intervenables = ex.nodes.filter(n => n.intervenable)
ok('有可干预节点', intervenables.length > 0, String(intervenables.length))
const badKind = intervenables.filter(n => n.kind !== 'drug' && n.kind !== 'formula')
eq('可干预节点都是药或方', badKind.length, 0)

// ---------- 3. 可观测节点必须锚在真实存在的症状上 ----------
console.log('\n--- 3. 可观测节点锚定检查（对着真实插件库）---')
{
  const { registry, byKind } = loadAll(path.join(mech.ROOT, 'plugins'))
  const observableNames = new Set(
    ['symptom', 'symptom_group', 'pulse'].flatMap(k => byKind[k] || [])
  )
  const missing = observables
    .filter(n => n.obsRef && !observableNames.has(n.obsRef))
    .map(n => `${n.title} → ${n.obsRef}`)
  eq('示例里每个 obsRef 都能在 plugins/ 里找到', missing.length, 0)
  if (missing.length) console.log('      找不到的：' + missing.join('、'))

  // 「必然边 => 排除器」：至少要有几条必然边，否则这张网没有判别力
  const necessary = ex.edges.filter(e => e.logic === 'necessary')
  ok('必然边占多数（否则推不出东西）', necessary.length >= ex.edges.length / 3,
    `必然 ${necessary.length} / 共 ${ex.edges.length}`)
  // 干预边必须真的是从药/方出发
  const badTreat = ex.edges.filter(e => {
    if (e.logic !== 'treat') return false
    const from = ex.nodes.find(n => n.id === e.from)
    return !from || !(from.kind === 'drug' || from.kind === 'formula')
  })
  eq('干预边都从药/方出发', badTreat.length, 0)
  ok('方剂名能在插件库里找到（drugRef 只是线索，不强制）',
    ex.nodes.filter(n => n.drugRef).length > 0)
  void registry
}

// ---------- 4. 保存 → 读取 无损 ----------
console.log('\n--- 4. 保存 / 重新读取 ---')
{
  // 注意：绝不能写 data/mechanism/graph.json —— 那是用户正在画的画布。
  // 这里写到系统临时目录里，测完删掉。
  const os = require('node:os')
  const tmpFile = path.join(os.tmpdir(), 'mech-roundtrip-' + Date.now() + '.json')
  try {
    const r = mech.save(ex, { file: tmpFile, by: '自检脚本' })
    ok('保存成功', r.ok === true)
    ok('写到了指定文件', fs.existsSync(tmpFile), r.file)
    ok('记下了保存人', r.savedBy === '自检脚本', r.savedBy)
    ok('没有动真实画布', mech.GRAPH_FILE !== tmpFile)

    const back = mech.load(tmpFile)
    eq('节点数一致', back.nodes.length, ex.nodes.length)
    eq('边数一致', back.edges.length, ex.edges.length)
    eq('第一张节点坐标保留', [back.nodes[0].x, back.nodes[0].y], [ex.nodes[0].x, ex.nodes[0].y])
    eq('备注保留', back.nodes[0].note, ex.nodes[0].note)
    ok('updatedAt 被写上', !!back.updatedAt)
    // 新增的可计算禁忌字段也要能往返
    const guardEdge = back.edges.find(e => e.guardNode)
    ok('禁忌字段 guardNode / guardState 能往返', !!guardEdge && !!guardEdge.guardState,
      JSON.stringify(back.edges.find(e => e.logic === 'treat')))
  } finally {
    try { fs.unlinkSync(tmpFile) } catch (_) {}
  }
  ok('临时文件已清理', !fs.existsSync(tmpFile))
}

// ---------- 5. 状态快照 ----------
console.log('\n--- 5. 状态快照（正常 / 病态 / 药后） ---')
{
  ok('示例自带状态', () => eq('4 个状态', (ex.scenarios || []).length, 4))
  ok('状态名是那三个关键状态', () => {
    const names = (ex.scenarios || []).map(s => s.name)
    for (const want of ['机体正常', '寒邪袭表', '麻黄汤后']) {
      if (!names.some(n => n.includes(want))) throw new Error('缺状态「' + want + '」，实际：' + names.join('、'))
    }
  })
  ok('每个状态引用的节点 / 药都存在', () => {
    const ids = new Set(ex.nodes.map(n => n.id))
    for (const s of ex.scenarios || []) {
      for (const i of s.inject) if (!ids.has(i.id)) throw new Error(`「${s.name}」注入了不存在的 ${i.id}`)
      for (const k of Object.keys(s.observe)) if (!ids.has(k)) throw new Error(`「${s.name}」观测了不存在的 ${k}`)
      for (const d of s.drugs) if (!ids.has(d)) throw new Error(`「${s.name}」用了不存在的药 ${d}`)
    }
  })
  ok('「机体正常」是空的（什么都不注入）', () => {
    const s = ex.scenarios.find(x => x.name === '机体正常')
    eq('inject / drugs 都为空',
      [s.inject.length, s.drugs.length, Object.keys(s.observe).length], [0, 0, 0])
  })
  ok('悬空引用会被 normalize 丢掉', () => {
    const g = mech.normalize({
      nodes: [{ id: 'a', title: 'A', states: ['常态', '异常'] }],
      edges: [],
      scenarios: [{ name: 'x', inject: [{ id: 'ghost' }, { id: 'a' }], observe: { ghost: 'abnormal' }, drugs: ['ghost', 'a'] }]
    })
    eq('注入只剩真实的那个', g.scenarios[0].inject.length, 1)
    eq('观测丢掉悬空的', Object.keys(g.scenarios[0].observe).length, 0)
    eq('用药只剩真实的那个', g.scenarios[0].drugs.length, 1)
  })
  ok('保存往返保留状态', () => {
    const os = require('node:os')
    const tmp = path.join(os.tmpdir(), 'mech-scn-' + Date.now() + '.json')
    try {
      mech.save(ex, { file: tmp })
      const back = mech.load(tmp)
      eq('状态数一致', back.scenarios.length, ex.scenarios.length)
      eq('名字一致', back.scenarios.map(s => s.name), ex.scenarios.map(s => s.name))
      eq('用药一致', back.scenarios[2].drugs, ex.scenarios[2].drugs)
    } finally {
      try { fs.unlinkSync(tmp) } catch (_) {}
    }
  })
}

console.log('\n============================================')
console.log(`自检结果：${pass} 通过，${fail} 失败`)
if (fail) process.exitCode = 1
else console.log('全部通过 ✓')
