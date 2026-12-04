module.exports = {
  name: '身体疼烦不能转侧',
  kind: 'symptom',
  trigger(text) { return ['身体疼烦', '浑身酸痛不能翻身', '不能转侧', '身体疼得不能动', '浑身又酸又痛', '翻身困难', '翻不了身', '身体疼得转不了身', '浑身酸痛', '浑身酸痛翻不了身', '身体疼得动不了', '浑身疼得不能翻身', '身体痛转不了身'].some(k => text.includes(k)) },
  negate(text) { return ['身体灵活'].some(k => text.includes(k)) },
  ask: '是不是浑身又酸又痛、翻个身都困难，心里还烦？'
}

