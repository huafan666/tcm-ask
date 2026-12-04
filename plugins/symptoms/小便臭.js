module.exports = {
  name: '小便臭',
  trigger(text) { return ['小便臭', '尿味大', '尿臭', '尿有骚味'].some(k => text.includes(k)) },
  ask: '是不是小便特别臭，味道大'
}
