module.exports = {
  name: '口疮',
  trigger(text) { return ['口疮'].some(k => text.includes(k)) },
  ask: '是不是有口疮'
}
