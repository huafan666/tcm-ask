module.exports = {
  name: '出汗多',
  ask: '是不是出汗很多，比一般人多',
  trigger(text) { return ['汗很多', '汗特别多', '容易出汗', '大汗淋漓', '浑身是汗', '出汗厉害'].some(k => text.includes(k)) }
}
