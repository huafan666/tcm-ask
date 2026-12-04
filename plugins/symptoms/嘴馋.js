module.exports = {
  name: '嘴馋',
  trigger(text) { return ['嘴馋', '总想吃', '嘴馋想吃东西', '老想吃东西', '控制不住想吃'].some(k => text.includes(k)) },
  ask: '是不是嘴馋'
}
