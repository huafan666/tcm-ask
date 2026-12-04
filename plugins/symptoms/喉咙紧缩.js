module.exports = {
  name: '喉咙紧缩',
  ask: '是不是喉咙像被掐住一样发紧、发憋？',
  trigger(text) { return ['嗓子发紧', '喉咙缩紧', '咽喉紧缩感', '咽部紧', '喉咙像被掐住'].some(k => text.includes(k)) }
}
