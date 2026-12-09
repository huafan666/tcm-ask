module.exports = {
  name: '牙周萎缩',
  trigger(text) { return ['牙周萎缩'].some(k => text.includes(k)) },
  ask: '是不是牙周萎缩'
}
