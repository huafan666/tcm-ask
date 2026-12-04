module.exports = {
  name: '放屁或转矢气',
  kind: 'symptom',
  trigger(text) { return ['放屁', '转矢气', '矢气', '有屁放', '排气', '爱放屁', '能放屁', '屁多', '放屁多', '老排气', '放响屁', '后阴排气'].some(k => text.includes(k)) },
  negate(text) { return ['不放屁', '没有屁', '无矢气', '不排气', '没屁放'].some(k => text.includes(k)) },
  ask: '是不是最近经常放屁、能排出气来？'
}
