module.exports = {
  name: '肚子绞痛或刺痛',
  trigger(text) { return ['肚子痛', '肚子绞痛', '肚子刺痛', '肚子拧着疼', '肚子一阵阵绞', '小肚子绞痛', '腹中绞痛', '肚子像针扎', '疼得冒冷汗'].some(k => text.includes(k)) },
  ask: '是不是肚子一阵阵地绞着痛，或者像针扎一样刺痛？'
}
