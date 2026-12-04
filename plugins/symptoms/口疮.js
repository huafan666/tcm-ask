module.exports = {
  name: '口疮',
  trigger(text) { return ['口疮', '嘴里长疮', '口腔溃疡', '嘴破了', '嘴里起疱'].some(k => text.includes(k)) },
  ask: '是不是有口疮'
}
