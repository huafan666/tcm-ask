module.exports = {
  name: '出黄汗',
  trigger(text) { return ['出黄汗', '汗是黄的', '汗把衣服染黄', '身上汗发黄', '衣服上汗渍发黄', '汗是黄颜色的', '汗把衣服染黄了', '黄汗', '汗发黄', '汗染黄衣服', '汗渍是黄的', '黄色的汗'].some(k => text.includes(k)) },
  negate(text) { return ['汗不发黄'].some(k => text.includes(k)) },
  ask: '是不是出的汗发黄，把内衣、被单染成黄色？'
}
