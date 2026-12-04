module.exports = {
  name: '脸颊痒',
  ask: '是不是脸颊痒痒的',
  trigger(text) { return ['脸痒', '脸颊发痒', '脸上一块痒'].some(k => text.includes(k)) }
}
