module.exports = {
  name: '头眩',
  kind: 'symptom',
  trigger(text) { return ['头眩', '头晕', '眩晕', '起则头眩', '头目眩晕', '一抬头就晕', '头昏目眩', '头晕眼花', '闭眼也转'].some(k => text.includes(k)) },
  negate(text) { return ['不眩'].some(k => text.includes(k)) },
  ask: '是不是头晕眼花，一站起来更晕（头眩）？'
}

