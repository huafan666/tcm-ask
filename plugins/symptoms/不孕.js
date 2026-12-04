module.exports = {
  name: '不孕',
  trigger(text) { return ['不孕', '怀不上', '要不上孩子', '久不受孕'].some(k => text.includes(k)) },
  ask: '是不是结婚后一直没能怀上孩子？'
}
