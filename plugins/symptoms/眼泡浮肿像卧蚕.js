module.exports = {
  name: '眼泡浮肿像卧蚕',
  trigger(text) { return ['眼泡浮肿', '眼皮肿得像卧蚕', '目下有卧蚕', '早上起来眼泡肿', '眼睛下面肿起来', '眼袋肿得亮', '眼下肿得像蚕', '眼袋浮肿', '眼下肿', '早上眼泡肿', '眼睑肿'].some(k => text.includes(k)) },
  negate(text) { return ['眼泡不肿'].some(k => text.includes(k)) },
  ask: '是不是眼睛下面（眼泡）浮肿起来，像一条卧着的蚕？'
}
