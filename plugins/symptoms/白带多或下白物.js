module.exports = {
  name: '白带多或下白物',
  trigger(text) { return ['白带多', '下白物', '白带量多', '分泌物多', '白带绵绵不断', '阴道流出白色物', '白带如水', '带下多'].some(k => text.includes(k)) },
  negate(text) { return ['白带正常'].some(k => text.includes(k)) },
  ask: '是不是白带（分泌物）特别多、绵绵不断？'
}
