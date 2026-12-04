module.exports = {
  name: '左肋痛',
  trigger(text) { return ['左肋痛', '左边肋骨痛', '左边肋骨不舒服', '左肋骨痛', '左侧胁痛'].some(k => text.includes(k)) },
  ask: '是不是左边肋骨这块不舒服，有时候还会痛？'
}
