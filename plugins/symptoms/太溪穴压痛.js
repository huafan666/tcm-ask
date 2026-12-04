module.exports = {
  name: '太溪穴压痛',
  ask: '是不是太溪穴压痛，网上搜一下太溪穴自己按一下，在脚腕内侧',
  trigger(text) { return ['太溪压痛', '内踝后按痛', '肾经原穴压痛'].some(k => text.includes(k)) }
}
