module.exports = {
  name: '恶风',
  kind: 'symptom',
  trigger(text) { return ['恶风', '怕风', '一吹风就难受', '见风就怕', '风扇空调一吹就受不了', '不敢开窗', '怕风口'].some(k => text.includes(k)) },
  negate(text) { return ['不怕风', '不恶风'].some(k => text.includes(k)) },
  ask: '是不是一吹风就觉得难受、想躲开，没风的时候反而还好？'
}

