module.exports = {
  name: 'gaoxueya',
  title: '高血压',
  trigger(text) { return ['高血压', '血压高'].some(k => text.includes(k)) },
  ask: '是不是高血压'
}
