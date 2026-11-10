module.exports = {
  name: 'feipang',
  title: '肥胖',
  trigger(text) { return ['很胖', '肥胖'].some(k => text.includes(k)) },
  ask: '是不是很肥胖'
}
