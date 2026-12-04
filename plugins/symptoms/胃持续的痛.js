module.exports = {
  name: '胃持续的痛',
  ask: '是不是胃持续的痛',
  trigger(text) { return ['胃一直疼', '胃疼不停', '胃里持续作痛', '胃脘久痛'].some(k => text.includes(k)) }
}
