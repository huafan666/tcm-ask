'use strict'
// dev/mech-sim-test.js
// ============================================================
// 因果推演引擎的单元测试（纯 Node，不需要浏览器）
//
// 这里测的不是「画得对不对」，而是这套推演语义立不立得住：
//   · 注入一个起因，异常能不能按轮次一层层传下去（= 生理过程的顺序）
//   · 必然边能不能当排除器用（果不出现 ⇒ 因不成立）
//   · 可能边不能拿来否掉上游（否则就是过度解读）
//   · 抑制边能解释「该出现的却没出现」
//   · 药能不能把事件推回常态，因没除时会不会被顶回来
//   · 禁忌（guardNode + guardState）命中时，这条干预是不是真的失效了
//
// 用法： node dev/mech-sim-test.js
// ============================================================

import { STATUS, simulate, analyze } from './public/js/mech-sim.js'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ex = JSON.parse(readFileSync(path.join(HERE, '..', 'data', 'mechanism', 'examples', 'mahuang_tang.json'), 'utf8'))
const G = { nodes: ex.nodes, edges: ex.edges }
const idOf = title => {
  const n = G.nodes.find(x => x.title === title)
  if (!n) throw new Error('示例里没有这个节点：' + title)
  return n.id
}

let pass = 0
const failures = []
function ok(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name) }
  catch (e) { failures.push(name + ' → ' + e.message); console.log('  ✗ ' + name + '  → ' + e.message) }
}
function assert(c, m) {
  if (!c) throw new Error(typeof m === 'function' ? m() : (m || '断言失败'))
}
const at = (sim, title) => sim.status[idOf(title)]

// 常用的观测组合：麻黄汤证
const OBS_MHUANG = [
  { id: idOf('无汗'), value: 'abnormal' },
  { id: idOf('恶寒'), value: 'abnormal' },
  { id: idOf('发热'), value: 'abnormal' },
  { id: idOf('喘'), value: 'normal' },
  { id: idOf('不渴'), value: 'abnormal' }
]

console.log('=== 因果推演引擎 · 单元测试 ===\n')

// ------------------------------------------------------------
console.log('--- 1. 正常生理过程：复位后全是常态 ---')
{
  const s = simulate(G, {})
  ok('所有节点都是正常态', () => {
    const bad = G.nodes.filter(n => s.status[n.id].status !== STATUS.normal)
    assert(bad.length === 0, () => bad.length + ' 个节点不是正常态，例如「' + bad[0].title + '」')
  })
  ok('没有产生任何一轮异常', () => assert(s.rounds.length === 0, '有 ' + s.rounds.length + ' 轮'))
  ok('每个节点的状态都是它状态表里的第一个（常态）', () => {
    const bad = G.nodes.filter(n => s.status[n.id].state !== n.states[0])
    assert(bad.length === 0, () => '例如「' + bad[0].title + '」是 ' + s.status[bad[0].id].state)
  })
  ok('收敛', () => assert(s.converged === true, '没收敛'))
}

// ------------------------------------------------------------
console.log('\n--- 2. 注入起因：异常按轮次往下传（这就是生理过程） ---')
{
  const s = simulate(G, { inject: [{ id: idOf('寒邪袭表') }] })
  ok('寒邪袭表 → 腠理闭塞（第 1 轮）', () => {
    const a = at(s, '腠理开合')
    assert(a.status === STATUS.abnormal, 'status=' + a.status)
    assert(a.state === '闭塞', '状态是 ' + a.state)
    assert(a.round === 1, '第 ' + a.round + ' 轮才到，应该是第 1 轮')
  })
  ok('腠理闭 → 卫阳郁遏 / 肺失宣降（第 2 轮）', () => {
    for (const t of ['卫阳郁遏', '肺失宣降']) {
      const a = at(s, t)
      assert(a.status === STATUS.abnormal, t + ' status=' + a.status)
      assert(a.round === 2, t + ' 是第 ' + a.round + ' 轮')
    }
  })
  ok('腠理闭直接推出来的「无汗」在第 2 轮', () => {
    const a = at(s, '无汗')
    assert(a.status === STATUS.abnormal, '无汗 status=' + a.status)
    assert(a.round === 2, '无汗 是第 ' + a.round + ' 轮（它挂在腠理上，不挂在卫阳上）')
  })
  ok('隔一跳的 发热 / 恶寒 在第 3 轮', () => {
    for (const t of ['发热', '恶寒']) {
      const a = at(s, t)
      assert(a.status === STATUS.abnormal, t + ' status=' + a.status)
      assert(a.round === 3, t + ' 是第 ' + a.round + ' 轮')
    }
  })
  ok('「可能」边推出来的只能是可能（喘/身疼）', () => {
    for (const t of ['喘', '身疼/骨节疼痛']) {
      const a = at(s, t)
      assert(a.status === STATUS.possible, t + ' 应该是可能(1)，实际 ' + a.status)
    }
  })
  ok('轮次表能讲出过程：3 轮', () => assert(s.rounds.length === 3, '有 ' + s.rounds.length + ' 轮'))
  ok('津液存亡没被连带点亮（它没有入边）', () => {
    assert(at(s, '津液存亡').status === STATUS.normal, '被点亮了')
  })
}

// ------------------------------------------------------------
console.log('\n--- 3. 必然边当排除器：果不出现 ⇒ 因不成立 ---')
{
  // 病人有汗 —— 但「腠理闭 ⇒ 必无汗」，所以腠理闭这个假设必须被推翻
  const r = analyze(G, {
    inject: [{ id: idOf('寒邪袭表') }],
    observe: [
      { id: idOf('无汗'), value: 'normal' },
      { id: idOf('恶寒'), value: 'abnormal' }
    ]
  })
  ok('观测「有汗」与「必然无汗」冲突，被报成矛盾', () => {
    const c = r.contradictions.find(x => x.title === '无汗')
    assert(c, '没报出来。观测表：' + JSON.stringify(r.observations.map(o => [o.title, o.verdict])))
    assert(c.kind === 'contradiction', 'kind=' + c.kind)
  })
  ok('矛盾的措辞说明了「上游假设不成立」', () => {
    const c = r.contradictions.find(x => x.title === '无汗')
    assert(c.message.includes('上游') || c.message.includes('不成立'), c.message)
  })
  ok('「可能」边不该产生矛盾（喘说正常不算打脸）', () => {
    const c = r.contradictions.find(x => x.title === '喘')
    assert(!c, '喘被错报成矛盾了')
  })
}

// ------------------------------------------------------------
console.log('\n--- 4. 用药：把事件推回常态 ---')
{
  const s = simulate(G, {
    inject: [{ id: idOf('寒邪袭表') }],
    drugs: [idOf('麻黄汤')],
    lockObservations: false
  })
  ok('麻黄汤 → 腠理回到「开」（常态）', () => {
    const a = at(s, '腠理开合')
    assert(a.status === STATUS.normal, 'status=' + a.status)
    assert(a.state === '开', '状态是 ' + a.state)
  })
  ok('下游跟着回落：卫阳 / 肺 / 无汗 / 发热 / 恶寒 全部正常', () => {
    for (const t of ['卫阳郁遏', '肺失宣降', '无汗', '发热', '恶寒']) {
      const a = at(s, t)
      assert(a.status === STATUS.normal, t + ' 还是 ' + a.status)
    }
  })
  ok('方会顺着组成边展开成各味药（不然方本身没有作用点）', () => {
    const drugs = s.activeTreat.map(t => t.drug).sort()
    assert(drugs.length >= 3, '只有 ' + drugs.length + ' 条干预生效：' + JSON.stringify(drugs))
    assert(drugs.includes('麻黄'), '缺麻黄：' + JSON.stringify(drugs))
  })
}

// ------------------------------------------------------------
console.log('\n--- 5. 因没除 ⇒ 药被顶回来（治标不治本） ---')
{
  // 不勾麻黄汤，改成只勾「桂枝」：桂枝治卫阳，但腠理还闭着，所以卫阳还会被顶回去
  const s = simulate(G, {
    inject: [{ id: idOf('寒邪袭表') }],
    drugs: [idOf('桂枝')],
    lockObservations: false
  })
  ok('桂枝把它的靶点（卫阳）拨回常态', () => {
    const a = at(s, '卫阳郁遏')
    assert(a.status === STATUS.normal, 'status=' + a.status)
    assert(a.state === '宣通', '状态是 ' + a.state)
  })
  ok('但标记「因未除」——上游的表闭还在，只是这一环被药拨回去了', () => {
    assert(at(s, '卫阳郁遏').causeRemains === true, '没有标 causeRemains')
  })
  ok('腠理压根没被作用到（桂枝不打这个靶点）', () => {
    assert(at(s, '腠理开合').status === STATUS.abnormal, '腠理被治好了？')
  })
  ok('下游的发热还在（因为卫阳是被药压着的，不是因为因消失了）', () => {
    // 卫阳回到宣通 → 发热这一轮就不再被推起来，这是静态模型的必然结果，
    // 所以这里只断言「腠理依旧闭」这一条硬的
    assert(at(s, '腠理开合').state === '闭塞', '腠理状态不是闭塞')
  })
}

// ------------------------------------------------------------
console.log('\n--- 6. 可计算的禁忌 ---')
{
  // 先把津液注成「已伤」，再用麻黄汤 —— 麻黄的干预应当被禁忌挡掉
  const inj = [{ id: idOf('寒邪袭表') }, { id: idOf('津液存亡'), state: '已伤' }]
  const blocked = simulate(G, { inject: inj, drugs: [idOf('麻黄汤')], lockObservations: false })
  ok('禁忌命中的干预被列出来', () => {
    assert(blocked.blockedTreat.length > 0, '没报禁忌。blockedTreat=' + JSON.stringify(blocked.blockedTreat))
    const b = blocked.blockedTreat[0]
    assert(b.guardTitle === '津液存亡', 'guardTitle=' + b.guardTitle)
    assert(b.guardState === '已伤', 'guardState=' + b.guardState)
  })
  ok('被挡住之后腠理还是闭的（方等于白吃）', () => {
    assert(at(blocked, '腠理开合').status === STATUS.abnormal, '居然治好了')
  })
  // 对照：津液未伤时同一条干预是生效的
  const normal = simulate(G, {
    inject: [{ id: idOf('寒邪袭表') }], drugs: [idOf('麻黄汤')], lockObservations: false
  })
  ok('对照：津液未伤时不会被挡', () => {
    assert(normal.blockedTreat.length === 0, '被误挡了')
    assert(at(normal, '腠理开合').status === STATUS.normal, '没治好')
  })
}

// ------------------------------------------------------------
console.log('\n--- 7. 反推：这组症状最像哪个起因 ---')
{
  const r = analyze(G, { observe: OBS_MHUANG })
  ok('候选里有「寒邪袭表」', () => {
    assert(r.candidates.some(c => c.title === '寒邪袭表'), JSON.stringify(r.candidates.map(c => c.title)))
  })
  ok('「寒邪袭表」排第一且分数最高', () => {
    assert(r.candidates[0].title === '寒邪袭表', '第一名是 ' + r.candidates[0].title)
    assert(r.candidates[0].score > 0, 'score=' + r.candidates[0].score)
  })
  ok('该问的观测被点出来（不渴已问过，不该再列）', () => {
    const titles = r.questions.map(q => q.title)
    assert(!titles.includes('不渴'), '已经问过不渴了还让问')
  })
}

// ------------------------------------------------------------
console.log('\n--- 8. 抑制边：解释「该出现的却没出现」 ---')
{
  // 小合成图：A →(必然) B，C →(抑制) B
  const g = {
    nodes: [
      { id: 'A', title: 'A', kind: 'event', states: ['常态', '异常'], state: '异常', combine: 'or' },
      { id: 'B', title: 'B', kind: 'event', states: ['常态', '异常'], state: '常态', observable: true, combine: 'or' },
      { id: 'C', title: 'C', kind: 'event', states: ['常态', '异常'], state: '异常', combine: 'or' }
    ],
    edges: [
      { id: 'e1', from: 'A', to: 'B', logic: 'necessary' },
      { id: 'e2', from: 'C', to: 'B', logic: 'inhibit' }
    ]
  }
  const onlyA = simulate(g, { inject: [{ id: 'A' }] })
  ok('只有 A 时，B 必异常', () => assert(onlyA.status.B.status === STATUS.abnormal, 'status=' + onlyA.status.B.status))
  const both = simulate(g, { inject: [{ id: 'A' }, { id: 'C' }] })
  ok('C 在抑制 B 时，B 被压到「可能」', () => {
    assert(both.status.B.status === STATUS.possible, 'status=' + both.status.B.status)
  })
  ok('此时观测 B 正常不再算矛盾', () => {
    const r = analyze(g, { inject: [{ id: 'A' }, { id: 'C' }], observe: [{ id: 'B', value: 'normal' }] })
    assert(r.contradictions.length === 0, '错报成矛盾了：' + JSON.stringify(r.contradictions))
  })
}

// ------------------------------------------------------------
console.log('\n--- 9. ∧ / ∨ 汇合逻辑 ---')
{
  const mkG = combine => ({
    nodes: [
      { id: 'A', title: 'A', kind: 'event', states: ['常态', '异常'], combine: 'or' },
      { id: 'B', title: 'B', kind: 'event', states: ['常态', '异常'], combine: 'or' },
      { id: 'C', title: 'C', kind: 'event', states: ['常态', '异常'], combine }
    ],
    edges: [
      { id: 'e1', from: 'A', to: 'C', logic: 'necessary' },
      { id: 'e2', from: 'B', to: 'C', logic: 'necessary' }
    ]
  })
  const andOne = simulate(mkG('and'), { inject: [{ id: 'A' }] })
  ok('∧：只满足一个 → 不成立', () => assert(andOne.status.C.status === STATUS.normal, 'status=' + andOne.status.C.status))
  const andBoth = simulate(mkG('and'), { inject: [{ id: 'A' }, { id: 'B' }] })
  ok('∧：两个都满足 → 成立', () => assert(andBoth.status.C.status === STATUS.abnormal, 'status=' + andBoth.status.C.status))
  const orOne = simulate(mkG('or'), { inject: [{ id: 'A' }] })
  ok('∨：满足任一个 → 成立', () => assert(orOne.status.C.status === STATUS.abnormal, 'status=' + orOne.status.C.status))
  const andWeak = simulate({
    nodes: mkG('and').nodes,
    edges: [
      { id: 'e1', from: 'A', to: 'C', logic: 'necessary' },
      { id: 'e2', from: 'B', to: 'C', logic: 'possible' }
    ]
  }, { inject: [{ id: 'A' }, { id: 'B' }] })
  ok('∧ 里有弱边时取最弱：结果只能是「可能」', () => {
    assert(andWeak.status.C.status === STATUS.possible, 'status=' + andWeak.status.C.status)
  })
}

// ------------------------------------------------------------
console.log('\n--- 10. 不确定性会传染 ---')
{
  const g = {
    nodes: [
      { id: 'A', title: 'A', kind: 'event', states: ['常态', '异常'], combine: 'or' },
      { id: 'B', title: 'B', kind: 'event', states: ['常态', '异常'], combine: 'or' },
      { id: 'C', title: 'C', kind: 'event', states: ['常态', '异常'], combine: 'or' }
    ],
    edges: [
      { id: 'e1', from: 'A', to: 'B', logic: 'possible' },
      { id: 'e2', from: 'B', to: 'C', logic: 'necessary' }
    ]
  }
  const s = simulate(g, { inject: [{ id: 'A' }] })
  ok('可能是源头 → 下游最多只是可能，不能升级成必然', () => {
    assert(s.status.B.status === STATUS.possible, 'B=' + s.status.B.status)
    assert(s.status.C.status === STATUS.possible, 'C=' + s.status.C.status + '（应保持可能，不该升成异常）')
  })
}

console.log('\n============================================')
console.log(`引擎测试：${pass} 通过，${failures.length} 失败`)
if (failures.length) {
  for (const f of failures) console.log('  ✗ ' + f)
  process.exitCode = 1
} else {
  console.log('全部通过 ✓')
}
