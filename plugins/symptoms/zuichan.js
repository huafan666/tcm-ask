module.exports = {
  name: 'zuichan',
  title: '嘴馋',
  trigger(text) { return ['嘴馋'].some(k => text.includes(k)) },
  ask: '是不是嘴馋'
}
