module.exports = {
  name: '乳房胀',
  trigger(text) { return ['乳房胀'].some(k => text.includes(k)) },
  ask: '是不是乳房胀'
}
