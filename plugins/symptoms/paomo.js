module.exports = {
  name: 'paomo',
  title: '小便泡沫',
  trigger(text) { return ['小便泡沫'].some(k => text.includes(k)) },
  ask: '是不是小便有泡沫',
}
