module.exports = {
  name: 'chideduo',
  title: '吃得多饿得快/不吃会心慌手抖',
  trigger(text) { return ['胃口非常好但是吃得多饿得快不吃就心慌手抖'].some(k => text.includes(k)) },
  ask: '是不是胃口非常好，但是吃得多饿得快，不吃就心慌手抖'
}
