module.exports = {
  name: '眼花',
  trigger(text) { return ['眼睛花', '眼花', '眼睛发花', '看东西花', '看东西模糊'].some(k => text.includes(k)) },
  ask: '是不是眼花'
}
