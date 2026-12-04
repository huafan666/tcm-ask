module.exports = {
  name: '喘',
  kind: 'symptom',
  trigger(text) { return ['喘', '气喘', '呼吸急促', '喘促', '喘得厉害', '气憋', '呼吸费劲', '喘不上气', '拉风箱似的'].some(k => text.includes(k)) },
  negate(text) { return ['不喘', '不气喘', '呼吸平稳'].some(k => text.includes(k)) },
  ask: '是不是呼吸急促、气不够用，动一动就喘？'
}
