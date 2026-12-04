module.exports = {
  name: '大实痛(拒按)',
  kind: 'symptom',
  trigger(text) { return ['大实痛', '肚子剧痛', '拒按', '按肚子痛更甚', '腹满不减拒按', '绞痛拒按', '痛得不敢碰', '疼得不敢碰', '碰都不敢碰', '疼得不能摸', '痛不可触近', '痛得打滚', '肚子疼得不敢碰', '一按就更痛', '肚子硬痛拒按'].some(k => text.includes(k)) },
  negate(text) { return ['按肚子舒服', '喜按', '肚子不痛'].some(k => text.includes(k)) },
  ask: '是不是肚子痛得厉害，一按更痛，根本不让碰？'
}
