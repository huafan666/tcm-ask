module.exports = {
  name: '虫积',
  trigger(text) { return ['肚子里有虫子', '排便有虫子', '肚里有虫', '打虫', '屁股痒有虫'].some(k => text.includes(k)) },
  ask: '是不是肚子里有虫子，或者大便里排出过虫子？'
}
