module.exports = {
  name: '痛经',
  trigger(text) { return ['痛经', '经期肚子疼', '来月经时痛', '月经一来就腹痛'].some(k => text.includes(k)) },
  ask: '是不是来月经时会痛经？'
}
