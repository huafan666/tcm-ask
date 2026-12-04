module.exports = {
  name: '小便清',
  trigger(text) { return ['小便清', '小便清长', '尿清', '尿色清淡'].some(k => text.includes(k)) },
  ask: '是不是小便清'
}
