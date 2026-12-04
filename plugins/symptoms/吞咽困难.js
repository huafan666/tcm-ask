module.exports = {
  name: '吞咽困难',
  trigger(text) { return ['吃东西吞不下去', '咽不下去', '吞不下去', '咽东西费劲', '哽在喉咙下不去', '食物咽不下'].some(k => text.includes(k)) },
  ask: '是不是咽东西费劲、咽不下去？'
}
