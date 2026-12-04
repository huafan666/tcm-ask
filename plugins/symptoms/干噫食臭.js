module.exports = {
  name: '干噫食臭',
  kind: 'symptom',
  trigger(text) { return ['干噫食臭', '嗳气带食物味', '打嗝有酸味', '嗳气有馊味', '打嗝有饭味', '嗳气酸腐', '嗝出馊味'].some(k => text.includes(k)) },
  negate(text) { return ['不打嗝'].some(k => text.includes(k)) },
  ask: '是不是打嗝嗳气时带着饭菜的酸馊味？'
}

