module.exports = {
  name: '牙关痛',
  trigger(text) { return ['牙痛', '牙疼', '牙齿痛', '牙根痛', '牙关疼'].some(k => text.includes(k)) },
  ask: '是不是牙关（腮帮子两边）会痛？'
}
