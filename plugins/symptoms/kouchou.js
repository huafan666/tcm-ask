module.exports = {
  name: 'kouchou',
  title: '口臭',
  trigger(text) { return ['口臭'].some(k => text.includes(k)) },
  ask: '是不是口臭'
}
