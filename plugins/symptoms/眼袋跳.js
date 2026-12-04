module.exports = {
  name: '眼袋跳',
  trigger(text) { return ['眼皮跳', '眼下眼皮跳', '眼睑跳动'].some(k => text.includes(k)) },
  ask: '是不是眼袋跳或者眼皮跳'
}
