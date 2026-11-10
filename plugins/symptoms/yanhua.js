module.exports = {
  name: 'yanhua',
  title: '眼花',
  trigger(text) { return ['眼睛花', '眼花'].some(k => text.includes(k)) },
  ask: '是不是眼花'
}
