module.exports = {
  name: '双腿无力',
  trigger(text) { return ['腿没力气', '腿发软', '站不起来', '腿无力', '腿软', '两腿没劲'].some(k => text.includes(k)) },
  ask: '是不是两条腿发软、没力气，站久了都吃力？'
}
