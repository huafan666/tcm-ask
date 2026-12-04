module.exports = {
  name: '如狂',
  kind: 'symptom',
  trigger(text) { return ['如狂', '发狂', '狂躁', '躁狂不安', '精神狂扰', '像疯了一样', '躁狂'].some(k => text.includes(k)) },
  negate(text) { return ['神志平静'].some(k => text.includes(k)) },
  ask: '是不是烦躁得厉害，坐立不安、像发狂一样？'
}

