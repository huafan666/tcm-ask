module.exports = {
  name: '卧蚕明显',
  trigger(text) { return ['卧蚕明显', '眼下有卧蚕', '下眼睑肿起一条', '眼睛下面鼓'].some(k => text.includes(k)) },
  ask: '是不是下眼皮那块（卧蚕）特别鼓，像肿起来一样？'
}
