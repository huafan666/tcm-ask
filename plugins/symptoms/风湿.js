module.exports = {
  name: '风湿',
  trigger(text) { return ['风湿病', '风湿痛', '风湿关节痛', '风湿犯了'].some(k => text.includes(k)) },
  ask: '是不是有风湿病'
}
