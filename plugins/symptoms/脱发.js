module.exports = {
  name: '脱发',
  trigger(text) { return ['脱发', '脱头发', '掉头发', '头发掉得厉害', '一抓一把头发'].some(k => text.includes(k)) },
  ask: '是不是最近掉头发明显变多？',
  contraindications: ['发为血之余']
}
