module.exports = {
  name: '阴部瘙痒',
  trigger(text) { return ['阴部瘙痒', '下面痒'].some(k => text.includes(k)) },
  ask: '是不是阴部瘙痒'
}
