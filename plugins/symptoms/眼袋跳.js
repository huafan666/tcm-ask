module.exports = {
  name: '眼袋跳',
  trigger(text) { return ['眼皮跳'].some(k => text.includes(k)) },
  ask: '是不是眼袋跳或者眼皮跳'
}
