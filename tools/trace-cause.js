'use strict'
// tools/trace-cause.js —— 归因反查：从「一个表现」反推到「可能是什么证候导致的」
//
// 为什么需要这个工具
// ------------------------------------------------------------
// 库里现在其实已经有归因层了，长这样：
//
//     脾虚生湿（根证候，没有 needs）
//     肾阳不足（根证候，没有 needs）
//     股骨头坏死.needs = ['pixu.yes', 'shengyangbuzu.yes']
//
// 也就是「eeds 的方向是 因 → 果」。而诊断要的是 **果 → 因**（溯因），
// needs 天然只做演绎（有因就能推出果），做不了反推。
// 所以这里用工具把反向索引算出来，而不是硬塞进 needs（那样会造环、也会把语义搞乱）。
//
// 三件事：
//   1. 给一个表现，列出「哪几组证候能导致它」
//   2. 给一组证候，列出「它们还能解释哪些别的表现」（鉴别用）
//   3. 给多个表现，求它们的**共同因**（交集）——这就是反向诊断
//
// 用法：
//   node tools/trace-cause.js 小便数
//   node tools/trace-cause.js 小便数 哮喘          多个表现求共同因
//   node tools/trace-cause.js --cause 脾虚生湿      看一个因能解释什么
//   node tools/trace-cause.js --list               列出所有根证候
//   node tools/trace-cause.js --check              归因层体检（因侧混了症状 / 环 / 孤因）
const path = require('path')
const ROOT = path.join(__dirname, '..')
const { loadAll } = require(path.join(ROOT, 'core', 'loader'))
const { registry } = loadAll(path.join(ROOT, 'plugins'))

// ---------- 基础：规范化 needs 成路径数组 ----------
function pathsOf(def) {
  const needs = def && def.needs
  if (!Array.isArray(needs) || !needs.length) return []
  return (Array.isArray(needs[0]) ? needs : [needs]).map(p => p.map(c => {
    const s = String(c)
    const i = s.lastIndexOf('.')
    const pol = i > 0 ? s.slice(i + 1) : 'yes'
    return { ref: i > 0 && (pol === 'yes' || pol === 'no') ? s.slice(0, i) : s, pol: pol === 'no' ? 'no' : 'yes' }
  }))
}

// ---------- 层：根证候 / 表现层 / 其它 ----------
// 根证候 = summary 且没有 needs（最底层的「因」）
const rootSet = new Set()
for (const [id, d] of Object.entries(registry)) {
  if (d.kind === 'summary' && !(Array.isArray(d.needs) && d.needs.length)) rootSet.add(id)
}

// 反向索引：某节点 → 哪些节点在 needs 里引用了它，用的哪条路径
const effectsOf = new Map()      // 因 -> [{ target, pathIndex, pol }]
const causesOf = new Map()       // 果 -> [{ ref, pol }][]（就是它的路径，过滤掉非因侧）
for (const [id, d] of Object.entries(registry)) {
  const paths = pathsOf(d)
  paths.forEach((p, pi) => {
    for (const c of p) {
      if (!effectsOf.has(c.ref)) effectsOf.set(c.ref, [])
      effectsOf.get(c.ref).push({ target: id, pathIndex: pi, pol: c.pol })
    }
  })
  if (!paths.length) continue   // 这里是模块顶层循环，必须用 continue，不能用 return（会直接结束整个模块）
  // 「果」的归因组合：只取根證候那一侧（症状/体征不算因）
  const combos = paths.map(p => p.filter(c => rootSet.has(c.ref) && c.pol === 'yes').map(c => c.ref))
  causesOf.set(id, combos)
}

const title = id => (registry[id] && registry[id].title) || id
const findByName = q => {
  const hits = []
  for (const [id, d] of Object.entries(registry)) {
    if (id === q) { hits.unshift(id); continue }
    if (d.title === q) { hits.unshift(id); continue }
    if ((d.title || '').includes(q)) hits.push(id)
  }
  return [...new Set(hits)]
}

const args = process.argv.slice(2)
const MODE_LIST = args.includes('--list')
const MODE_CHECK = args.includes('--check')
const ci = args.indexOf('--cause')
const CAUSE = ci >= 0 ? args[ci + 1] : null
const queries = args.filter(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--cause')

// ---------- --check：归因层体检 ----------
if (MODE_CHECK) {
  console.log('=== 归因层体检 ===')
  console.log('根证候（无 needs）：' + rootSet.size + ' 个')
  let bad = 0
  // 1. 「归因规则」的因侧不该混进「果」
  //    只查**表现层**（summary，且 needs 里确实含根证候的那种）。
  //    方剂引用证候是正常的（方剂本来就靠证候判），不算问题。
  for (const [id, combos] of causesOf) {
    const def = registry[id]
    if (!def || def.kind !== 'summary') continue
    if (!combos.some(c => c.length)) continue      // 不是归因规则，跳过
    const paths = pathsOf(def)
    paths.forEach((p, pi) => {
      const hasRoot = p.some(c => rootSet.has(c.ref) && c.pol === 'yes')
      if (!hasRoot) return
      const nonCause = p.filter(c => c.pol === 'yes' && !rootSet.has(c.ref) && registry[c.ref] && registry[c.ref].kind === 'summary')
      if (nonCause.length) {
        bad++
        console.log('  ⚠ ' + title(id) + ' 路径' + (pi + 1) + ' 的因侧混进了「果」：' +
          nonCause.map(c => title(c.ref)).join('、') +
          '\n      建议：归因规则只由根证候组成；症状/体征应该放在这条路径之外单独判')
      }
    })
  }
  // 2. 根证候之间不能互为因果（环）
  for (const [id, combos] of causesOf) {
    for (const combo of combos) {
      if (combo.includes(id)) { bad++; console.log('  ✗ 自环：' + title(id) + ' 的因里包含自己') }
    }
  }
  // 3. 孤因：从来没解释过任何东西的根证候
  const lonely = [...rootSet].filter(r => !(effectsOf.get(r) || []).some(e => e.pol === 'yes'))
  if (lonely.length) { console.log('  · 还没解释过任何东西的根证候：' + lonely.map(title).join('、')) }
  console.log(bad ? '\n有问题 ' + bad + ' 处' : '\n归因层结构正常 ✓')
  console.log('（「因侧混进果」不是错误，但会削弱反推——建议归因规则只由根证候组成）')
  process.exitCode = 0; return
}

// ---------- --list ----------
if (MODE_LIST) {
  console.log('=== 根证候（没有 needs，只作为「因」存在）===')
  const rows = [...rootSet].map(id => {
    const n = (effectsOf.get(id) || []).filter(e => e.pol === 'yes').length
    return { id, n }
  }).sort((a, b) => b.n - a.n)
  for (const r of rows) console.log('  ' + title(r.id).padEnd(12) + ' 解释了 ' + r.n + ' 个表现')
  if (!rows.length) console.log('  （还没有）')
  process.exitCode = 0; return
}

// ---------- --cause：一个因能解释什么 ----------
if (CAUSE) {
  const ids = findByName(CAUSE).filter(id => registry[id])
  if (!ids.length) { console.log('找不到节点：' + CAUSE); process.exitCode = 1; return }
  const id = ids[0]
  console.log('=== ' + title(id) + '（' + id + '）能解释什么 ===')
  const eff = (effectsOf.get(id) || []).filter(e => e.pol === 'yes')
  if (!eff.length) { console.log('  （还没有任何节点引用它）'); process.exitCode = 0; return }
  const byTarget = new Map()
  for (const e of eff) {
    if (!byTarget.has(e.target)) byTarget.set(e.target, [])
    byTarget.get(e.target).push(e.pathIndex + 1)
  }
  for (const [t, ps] of byTarget) {
    const others = causesOf.get(t) ? causesOf.get(t)[0].filter(x => x !== id).map(title) : []
    console.log('  → ' + title(t) + '  (路径' + ps.join('/') + ')' +
      (others.length ? '   还需要同时有：' + others.join(' + ') : '   单独就能解释'))
  }
  process.exitCode = 0; return
}

// ---------- 默认：从表现反推 ----------
if (!queries.length) {
  console.log('用法：')
  console.log('  node tools/trace-cause.js 小便数            反推「小便数」可能由什么导致')
  console.log('  node tools/trace-cause.js 小便数 哮喘        求共同因')
  console.log('  node tools/trace-cause.js --cause 脾虚生湿   看一个因能解释什么')
  console.log('  node tools/trace-cause.js --list            列出所有根证候')
  console.log('  node tools/trace-cause.js --check           归因层体检')
  process.exitCode = 0; return
}

const targets = []
for (const q of queries) {
  const ids = findByName(q).filter(id => causesOf.has(id) || rootSet.has(id))
  if (!ids.length) { console.log('⚠ 找不到可反推的节点：' + q + '（它可能是个症状，没有归因规则）'); continue }
  targets.push({ q, id: ids[0] })
}

console.log('=== 从表现反推病因 ===')
for (const t of targets) {
  console.log('\n【' + title(t.id) + '】')
  const combos = (causesOf.get(t.id) || []).filter(c => c.length)
  if (!combos.length) { console.log('  （没有归因规则：它的 needs 里没有根证候）'); continue }
  combos.forEach((c, i) => {
    console.log('  组合' + (i + 1) + '：' + c.map(title).join(' + ') + '  ⇒ ' + title(t.id))
    for (const cid of c) {
      const others = (effectsOf.get(cid) || []).filter(e => e.pol === 'yes' && e.target !== t.id)
      const uniq = [...new Set(others.map(e => title(e.target)))]
      if (uniq.length) console.log('      其中「' + title(cid) + '」还会导致：' + uniq.slice(0, 8).join('、') + (uniq.length > 8 ? ' …' : ''))
    }
  })
}

// 多个表现 → 求共同因
if (targets.length >= 2) {
  console.log('\n=== 共同因（' + targets.map(t => title(t.id)).join(' + ') + '）===')
  const sets = targets.map(t => {
    const s = new Set()
    for (const c of (causesOf.get(t.id) || [])) for (const x of c) s.add(x)
    return s
  })
  const common = [...sets[0]].filter(x => sets.every(s => s.has(x)))
  if (!common.length) console.log('  没有共同的根证候 —— 说明这几个表现可能要分别找原因')
  else {
    for (const c of common) {
      // 有几个表现是这个因所在组合能覆盖的
      const covers = targets.filter((t, i) => sets[i].has(c)).map(t => title(t.id))
      console.log('  ' + title(c) + '  ← 解释了其中 ' + covers.length + ' 个：' + covers.join('、'))
    }
    console.log('\n  说明：共同因越多、覆盖越广，「' + title(common[0]) + '」这一类底层的可能性就越大。')
  }
}
