module.exports = {
  name: '眼眶肿',
  trigger(text) { return ['眼眶肿'].some(k => text.includes(k)) },
  ask: '是不是眼眶肿'
}
