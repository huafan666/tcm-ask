module.exports = {
  name: 'fengshi',
  title: '风湿',
  trigger(text) { return ['风湿病'].some(k => text.includes(k)) },
  ask: '是不是有风湿病'
}
