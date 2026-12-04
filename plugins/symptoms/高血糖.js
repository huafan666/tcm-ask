module.exports = {
  name: '高血糖',
  trigger(text) { return ['高血糖', '血糖高', '血糖偏高的', '糖尿病'].some(k => text.includes(k)) },
  ask: '是不是高血糖',
}
