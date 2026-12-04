module.exports = {
  name: '小便痛',
  ask: '是不是小便痛',
  trigger(text) { return ['尿痛', '小便疼', '尿的时候刺痛', '小便涩痛', '尿路刺痛'].some(k => text.includes(k)) }
}
