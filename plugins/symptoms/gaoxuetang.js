module.exports = {
  name: 'gaoxuetang',
  title: '高血糖',
  trigger(text) { return ['高血糖', '血糖高'].some(k => text.includes(k)) },
  ask: '是不是高血糖',
}
