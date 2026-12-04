module.exports = {
  name: '耳朵湿',
  ask: '是不是耳朵里面湿湿的，或者容易潮湿',
  trigger(text) { return ['耳朵流水', '耳朵湿漉漉', '耳内潮湿', '耳朵里湿', '耳中流水'].some(k => text.includes(k)) }
}
