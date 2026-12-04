module.exports = {
  name: '风池穴痛',
  trigger(text) { return ['头后面痛', '后脖子痛', '后脑勺痛', '风池痛', '后脑勺疼', '后脖子疼', '风池压痛'].some(k => text.includes(k)) },
  ask: '是不是后脑勺、后脖子这块（风池穴附近）发痛、发紧？'
}
