module.exports = {
  name: '眼珠内胀',
  trigger(text) { return ['眼珠内胀'].some(k => text.includes(k)) },
  ask: '是不是眼珠内胀'
}
