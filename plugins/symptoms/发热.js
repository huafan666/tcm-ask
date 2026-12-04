module.exports = {
  name: '发热',
  kind: 'symptom',
  trigger(text) { return ['发热', '发烧', '体温高', '有点烧', '有点热', '身上发烫', '烧起来了', '体温偏高', '低烧', '高烧', '身上滚烫'].some(k => text.includes(k)) },
  ask: '是不是身上发热、摸着发烫，或者量体温偏高？'
}
