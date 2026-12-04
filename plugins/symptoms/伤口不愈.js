module.exports = {
  name: '伤口不愈',
  trigger(text) { return ['伤口好不了', '伤口老不收口', '疮口不收', '溃口久不收'].some(k => text.includes(k)) },
  ask: '是不是破了的伤口不能很好的自愈'
}
