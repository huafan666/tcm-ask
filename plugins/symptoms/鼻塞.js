module.exports = {
  name: '鼻塞',
  ask: '是不是经常容易鼻塞，一个不通气也算',
  trigger(text) { return ['鼻子不通', '鼻子堵', '鼻不通气', '晚上鼻子堵', '闻不着味'].some(k => text.includes(k)) }
}
