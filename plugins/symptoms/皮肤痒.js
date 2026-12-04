module.exports = {
  name: '皮肤痒',
  trigger(text) { return ['皮肤痒', '身上痒', '身上发痒', '皮肤瘙瘁', '痒得难受', '越挠越痒'].some(k => text.includes(k)) },
  ask: '是不是皮肤特别痒，总想抓？'
}
