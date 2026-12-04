module.exports = {
  name: '吐蛔虫',
  kind: 'symptom',
  trigger(text) { return ['吐虫', '吐蛔', '吐蛔虫', '吐出蛔虫', '吐蛔出', '大便出虫', '吐虫子', '大便有虫'].some(k => text.includes(k)) },
  negate(text) { return ['没吐虫', '无虫'].some(k => text.includes(k)) },
  ask: '是不是吐出过或者拉出过蛔虫？'
}
