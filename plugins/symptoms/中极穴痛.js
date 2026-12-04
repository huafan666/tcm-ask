module.exports = {
  name: '中极穴痛',
  ask: '是不是腹部肚脐上面一些（中极穴）痛，有时候痛一下也算',
  trigger(text) { return ['小腹正中压痛', '中极穴按痛', '膀胱位置的压痛'].some(k => text.includes(k)) }
}
