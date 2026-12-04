module.exports = {
  name: '左侧肋骨酸',
  trigger(text) { return ['左侧的肋骨酸', '左侧肋骨酸', '左侧肋骨发酸', '左肋酸', '左边肋骨酸软'].some(k => text.includes(k)) },
  ask: '是不是左边肋骨那块特别酸？'
}
