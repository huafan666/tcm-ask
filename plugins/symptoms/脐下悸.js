module.exports = {
  name: '脐下悸',
  kind: 'symptom',
  trigger(text) { return ['脐下悸', '小腹跳', '肚脐下悸动', '下腹悸', '肚脐下跳', '小腹跳动', '脐下悸动'].some(k => text.includes(k)) },
  negate(text) { return ['腹不悸'].some(k => text.includes(k)) },
  ask: '是不是肚脐下面（小腹）能感觉一跳一跳地动（脐下悸）？'
}

