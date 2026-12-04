module.exports = {
  name: '脉沉细',
  kind: 'pulse',
  ask: '是不是脉沉细',
  trigger(text) { return ['脉沉细', '沉细', '脉沉', '脉细', '沉细脉', '脉细沉'].some(k => text.includes(k)) }
}
