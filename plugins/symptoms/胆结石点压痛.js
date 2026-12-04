module.exports = {
  name: '胆结石点压痛',
  ask: '是不是胆结石点压起来痛？',
  trigger(text) { return ['胆囊点按痛', '右肋下压痛', '胆囊区压痛'].some(k => text.includes(k)) }
}
