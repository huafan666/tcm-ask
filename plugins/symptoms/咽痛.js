module.exports = {
  name: '咽痛',
  kind: 'symptom',
  trigger(text) { return ['咽痛', '喉咙痛', '嗓子痛', '咽喉痛', '咽干痛', '嗓子疼', '喉咙疼', '咽东西疼', '咽喉肿痛', '嗓子吞口水都疼'].some(k => text.includes(k)) },
  negate(text) { return ['嗓子不痛', '咽不痛', '喉咙不痛'].some(k => text.includes(k)) },
  ask: '是不是嗓子（喉咙）痛？'
}
