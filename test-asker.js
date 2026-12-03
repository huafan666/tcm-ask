// test-asker.js
// 验证问诊器：两个方【桂枝汤】和【桂枝加厚朴杏子汤】共用一个"喘"来区分。
// 场景: 病人报"发热、出汗、怕风"(桂枝汤证成立)，但喘未知 → 反问"有没有喘"。
//       答 no → 桂枝汤；答 yes → 加厚朴杏子汤。
//
// 注意：这里的 registry 是手写的测试夹具（不走 loader），
// 节点名就是中文名，不再有 title 字段（title 已废弃，engine 会兜底成 name）。
const { Engine } = require('./engine/engine')
const { Asker } = require('./engine/asker')

const sym = (name, trig, neg) => {
  const d = { name, kind: 'symptom', trigger: t => trig.some(k => t.includes(k)) }
  if (neg) d.negate = t => neg.some(k => t.includes(k))
  return d
}

const registry = {
  发热: sym('发热', ['发热']),
  汗出: sym('汗出', ['汗', '出汗'], ['没汗', '不出汗']),
  恶风: sym('恶风', ['恶风', '怕风']),
  喘: sym('喘', ['喘'], ['不喘']),
  桂枝汤: { name: '桂枝汤', kind: 'formula', needs: ['发热.yes', '汗出.yes', '恶风.yes', '喘.no'] },
  桂枝加厚朴杏子汤: { name: '桂枝加厚朴杏子汤', kind: 'formula', needs: ['发热.yes', '汗出.yes', '恶风.yes', '喘.yes'] }
}

let pass = 0, fail = 0
function check(name, got, want) {
  if (got === want) pass++
  else { fail++; console.log(`✗ ${name}: 期望${want} 实际${got}`) }
}

// --- 场景1: 报桂枝证，喘未知 → 应反问"喘" ---
let e = new Engine(registry)
const feed = (engine, text) => { engine.feed(text); engine.recompute ? engine.recompute() : null }
feed(e, '我发热，出汗，怕风')
let a = new Asker(e)
let q = a.nextQuestion()
console.log('场景1 反问建议:', q ? q.title : '(无)')
check('场景1 反问喘', q && q.leaf, '喘')
check('场景1 桂枝汤暂未定', e.state['桂枝汤'], 'unknown')
check('场景1 加厚朴暂未定', e.state['桂枝加厚朴杏子汤'], 'unknown')

// --- 场景2: 病人答"不喘" → 桂枝汤 yes，加厚朴被阻断 no ---
feed(e, '不喘')
a = new Asker(e)
console.log('场景2 桂枝汤:', e.state['桂枝汤'], ' 加厚朴:', e.state['桂枝加厚朴杏子汤'])
check('场景2 桂枝汤成立', e.state['桂枝汤'], 'yes')
check('场景2 加厚朴被废弃', e.state['桂枝加厚朴杏子汤'], 'no')

// --- 场景3: 重新来，病人答"喘" → 加厚朴 yes，桂枝被阻断 ---
e = new Engine(registry)
feed(e, '我发热，出汗，怕风')
feed(e, '有点喘')
console.log('场景3 桂枝汤:', e.state['桂枝汤'], ' 加厚朴:', e.state['桂枝加厚朴杏子汤'])
check('场景3 加厚朴成立', e.state['桂枝加厚朴杏子汤'], 'yes')
check('场景3 桂枝被废弃', e.state['桂枝汤'], 'no')

console.log(`\n结果: ${pass} 通过, ${fail} 失败`)
process.exitCode = fail > 0 ? 1 : 0
