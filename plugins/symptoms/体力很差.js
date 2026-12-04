module.exports = {
  name: '体力很差',
  trigger(text) { return ['体力差', '没力气', '没劲', '不想动', '容易累', '干点活就累'].some(k => text.includes(k)) },
  ask: '是不是体力很差，稍微动一动就累、没劲？'
}
