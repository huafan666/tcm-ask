module.exports = {
  name: '胃痛（胃出血）',
  trigger(text) { return ['胃痛', '胃出血', '胃疼', '胃部疼痛', '胃里痛'].some(k => text.includes(k)) },
  negate(text) { return ['胃挺舒服的', '胃没事', '胃舒服'].some(k => text.includes(k)) },
  ask: '是不是胃这块会痛，或者有过胃出血？'
}
