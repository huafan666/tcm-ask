module.exports = {
  name: '清晨皮肤痒',
  ask: '是不是凌晨3-5点皮肤痒会厉害',
  trigger(text) { return ['早上皮肤痒', '清晨痒', '一早起来就痒'].some(k => text.includes(k)) }
}
