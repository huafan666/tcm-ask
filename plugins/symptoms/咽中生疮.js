module.exports = {
  name: '咽中生疮',
  kind: 'symptom',
  trigger(text) { return ['咽中生疮', '咽喉生疮', '喉咙长疮', '咽有疮', '咽喉溃烂', '喉咙里长疮', '嗓子眼溃烂', '咽喉起疱'].some(k => text.includes(k)) },
  negate(text) { return ['咽喉没疮', '喉咙没长疮'].some(k => text.includes(k)) },
  ask: '是不是喉咙里长疮、溃烂，疼得厉害？'
}
