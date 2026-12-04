module.exports = {
  name: '肥胖',
  trigger(text) { return ['很胖', '肥胖', '体重超标', '胖', '肉多'].some(k => text.includes(k)) },
  ask: '是不是很肥胖'
}
