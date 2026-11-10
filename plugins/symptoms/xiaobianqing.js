module.exports = {
  name: 'xiaobianqing',
  title: '小便清',
  trigger(text) { return ['小便清'].some(k => text.includes(k)) },
  ask: '是不是小便清'
}
