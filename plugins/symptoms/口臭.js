module.exports = {
  name: '口臭',
  trigger(text) { return ['口臭', '嘴里有味', '口气重', '口中有臭味', '说话有味道'].some(k => text.includes(k)) },
  ask: '是不是口臭'
}
