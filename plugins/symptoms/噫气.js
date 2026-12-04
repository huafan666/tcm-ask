module.exports = {
  name: '噫气',
  kind: 'symptom',
  trigger(text) { return ['噫气', '嗳气', '老打嗝', '嗳气不除', '嗳气不止', '气从胃里上来', '打长嗝'].some(k => text.includes(k)) },
  negate(text) { return ['不打嗝'].some(k => text.includes(k)) },
  ask: '是不是经常打嗝、嗳气，停不下来？'
}

