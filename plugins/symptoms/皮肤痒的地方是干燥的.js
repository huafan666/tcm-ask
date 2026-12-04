module.exports = {
  name: '皮肤痒的地方是干燥的',
  ask: '是不是皮肤痒的地方是干燥的',
  trigger(text) { return ['干痒', '皮肤干还痒', '痒的地方起皮', '干燥脱屑发痒'].some(k => text.includes(k)) }
}
