module.exports = {
  name: '双足冷',
  ask: '是不是两个脚很冷呢',
  trigger(text) { return ['两只脚冷', '脚冷', '脚一直是凉的', '脚冰', '脚像泡在冷水里'].some(k => text.includes(k)) }
}
