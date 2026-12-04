module.exports = {
  name: '自觉身热',
  trigger(text) { return ['身体热', '感觉热', '燥热', '自己觉得热', '心里觉得发热', '总觉得身上热', '说不清但就是热', '身上有热感'].some(k => text.includes(k)) },
  ask: '是不是自己觉得身上燥热，但一点也不怕冷？'
}
