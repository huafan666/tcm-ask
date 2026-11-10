module.exports = {
  name: 'shangkoubuyu',
  title: '伤口不愈',
  trigger(text) { return ['伤口好不了'].some(k => text.includes(k)) },
  ask: '是不是破了的伤口不能很好的自愈'
}
