module.exports = {
  name: '微寒',
  kind: 'symptom',
  trigger(text) { return ['微寒', '稍怕冷', '轻度恶寒', '有点怕冷', '稍微怕冷', '略微发冷', '怕冷不厉害', '轻度怕冷'].some(k => text.includes(k)) },
  negate(text) { return ['不怕冷'].some(k => text.includes(k)) },
  ask: '是不是有点怕冷，但不算厉害？'
}
