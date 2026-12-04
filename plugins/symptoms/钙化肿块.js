module.exports = {
  name: '钙化肿块',
  trigger(text) { return ['钙化肿起来', '肿起来的硬的', '硬得像石头', '肿块发硬', '钙化的硬块'].some(k => text.includes(k)) },
  ask: '是不是摸到身上有硬硬的、像石头一样的肿块？'
}
