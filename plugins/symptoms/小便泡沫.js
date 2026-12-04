module.exports = {
  name: '小便泡沫',
  trigger(text) { return ['小便泡沫', '尿泡泡多', '泡沫尿', '尿里有沫'].some(k => text.includes(k)) },
  ask: '是不是小便有泡沫',
}
