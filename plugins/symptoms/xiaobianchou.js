module.exports = {
  name: 'xiaobianchou',
  title: '小便臭',
  trigger(text) { return ['小便臭'].some(k => text.includes(k)) },
  ask: '是不是小便特别臭，味道大'
}
