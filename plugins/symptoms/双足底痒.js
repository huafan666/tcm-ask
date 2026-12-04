module.exports = {
  name: '双足底痒',
  ask: '是不是两个脚底板痒，足底痒',
  trigger(text) { return ['脚底痒', '脚心痒', '脚板底痒'].some(k => text.includes(k)) }
}
