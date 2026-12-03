// dev/store-test.js
// 回归测试：画布状态中心的「改动计数」必须把删除算进去。
// 这条 bug 的原始表现：删完节点顶栏还是 0 处改动 → 点「重新载入」不弹确认 → 节点又回来了。
//
// 用法：node dev/store-test.js
import * as S from '../dev/public/js/store.js'

let pass = 0, fail = 0
const ok = (label, cond, detail) => {
  if (cond) { pass++; console.log('  ✓ ' + label) }
  else { fail++; console.log('  ✗ ' + label + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')) }
}

const graphData = {
  stats: {},
  dirs: { symptom: 'symptoms', summary: 'syndromes' },
  naturalKind: {},
  layout: { nodes: { 甲症状: { x: 10, y: 10 }, 乙方剂: { x: 20, y: 20 } }, viewport: null },
  nodes: [
    { name: '甲症状', title: '甲症状', kind: 'symptom', dir: 'symptoms', file: '甲症状.js', editable: true, trigger: ['甲'], negate: [], ask: '', needs: [], contraindications: [], modes: {} },
    { name: '乙方剂', title: '乙方剂', kind: 'formula', dir: 'syndromes', file: '乙方剂.js', editable: true, trigger: [], negate: [], ask: '', needs: [[{ ref: '甲症状', pol: 'yes' }]], contraindications: [], modes: {} }
  ]
}

S.loadGraph(graphData)
ok('初始没有待保存改动', S.pendingChanges().count === 0 && !S.hasChanges())

S.deleteNode('甲症状')
const p1 = S.pendingChanges()
ok('删掉一个节点 → 计入 1 处删除', p1.deleted === 1, p1)
ok('pendingChanges().count 含删除', p1.count === 1, p1)
ok('hasChanges() 为真（否则关窗口不会拦）', S.hasChanges() === true)
ok('dirtyNames() 仍为空（它只统计还存在的节点）', S.dirtyNames().length === 0, S.dirtyNames())
ok('布局里的位置一并删除', !S.S.layout.nodes['甲症状'], Object.keys(S.S.layout.nodes))
ok('引用它的条件被摘掉', S.S.nodes.get('乙方剂').needs.every(p => p.every(c => c.ref !== '甲症状')))

S.undo()
ok('撤销后节点回来、删除计数归零', !!S.S.nodes.get('甲症状') && S.pendingChanges().deleted === 0, S.pendingChanges())

S.deleteNode('甲症状')
S.markSaved()
ok('markSaved() 后待保存清空', S.pendingChanges().count === 0 && !S.hasChanges())
ok('markSaved() 不会把节点加回来', !S.S.nodes.get('甲症状'))

// 只改字段的旧行为不能坏
S.loadGraph(graphData)
S.update('甲症状', { ask: '是不是甲？' })
ok('改字段仍计入改动数', S.pendingChanges().edited === 1 && S.hasChanges(), S.pendingChanges())

console.log(`\n结果: ${pass} 通过, ${fail} 失败`)
process.exitCode = fail ? 1 : 0
