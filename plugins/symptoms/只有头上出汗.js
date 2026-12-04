module.exports = {
  name: '只有头上出汗',
  trigger(text) { return ['只有头上出汗', '但头汗出', '光头上冒汗', '身上不出汗就头部出汗', '头上一直冒汗', '汗只在头上', '头和脖子出汗', '就头部冒汗', '身上干头出汗', '头顶冒汗'].some(k => text.includes(k)) },
  negate(text) { return ['全身都出汗'].some(k => text.includes(k)) },
  ask: '是不是只有头上出汗，身上其他地方不出汗？'
}
