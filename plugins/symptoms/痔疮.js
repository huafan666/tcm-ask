module.exports = {
  name: '痔疮',
  ask: '是不是有痔疮',
  trigger(text) { return ['痔疮疼', '大便带痔', '外痔', '内痔', '肛门口有肉球'].some(k => text.includes(k)) }
}
