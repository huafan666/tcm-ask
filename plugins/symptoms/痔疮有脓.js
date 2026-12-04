module.exports = {
  name: '痔疮有脓',
  ask: '是不是有痔疮的时候还有脓',
  trigger(text) { return ['痔疮出脓', '痔疮流脓', '肛周有脓', '肛门流脓'].some(k => text.includes(k)) }
}
