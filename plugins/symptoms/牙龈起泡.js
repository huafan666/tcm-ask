module.exports = {
  name: '牙龈起泡',
  trigger(text) { return ['牙龈起泡'].some(k => text.includes(k)) },
  ask: '是不是牙龈起泡'
}
