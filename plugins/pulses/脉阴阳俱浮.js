module.exports = {
  name: '脉阴阳俱浮',
  kind: 'pulse',
  trigger(text) { return ['脉阴阳俱浮', '阴阳俱浮', '两关俱浮', '寸关尺都浮'].some(k => text.includes(k)) },
  negate(text) { return ['脉不浮'].some(k => text.includes(k)) },
  ask: '是不是有人给你把过脉，说寸关尺三部都浮（脉阴阳俱浮）？'
}
