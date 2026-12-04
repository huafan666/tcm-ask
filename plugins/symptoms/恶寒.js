module.exports = {
  name: '恶寒',
  kind: 'symptom',
  trigger(text) { return ['恶寒', '怕冷', '发冷', '冷得慌', '一阵阵发冷', '寒战', '打冷战', '怕凉', '遇到风就冷', '浑身发凉', '冷得发抖'].some(k => text.includes(k)) },
  negate(text) { return ['不怕冷', '不冷'].some(k => text.includes(k)) },
  ask: '是不是特别怕冷、想盖被子，多穿衣服也还是冷？'
}

