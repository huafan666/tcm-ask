module.exports = {
  name: '少腹急结',
  kind: 'symptom',
  trigger(text) { return ['少腹急结', '小腹硬', '少腹硬满', '下腹急结', '小腹拘急硬结', '下腹拘急', '小肚子硬邦邦'].some(k => text.includes(k)) },
  negate(text) { return ['腹不硬'].some(k => text.includes(k)) },
  ask: '是不是小肚子发硬、绷得紧，按着有点痛？'
}

