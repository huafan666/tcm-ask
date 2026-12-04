module.exports = {
  name: '口齿不清',
  trigger(text) { return ['口齿不清', '说话不利索', '说话不清楚', '说话含糊', '吐字不清', '说话不利落'].some(k => text.includes(k)) },
  ask: '是不是说话吐字不清、不利索？'
}
