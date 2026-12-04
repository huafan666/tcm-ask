module.exports = {
  name: '干呕吐涎沫',
  kind: 'symptom',
  trigger(text) { return ['干呕', '吐涎沫', '干呕吐涎沫', '吐清水', '吐清涎', '干呕想吐吐不出', '干呕吐清水', '干呕吐白沫', '吐清稀涎沫'].some(k => text.includes(k)) },
  negate(text) { return ['不干呕', '不吐清涎'].some(k => text.includes(k)) },
  ask: '是不是想吐又吐不出东西（干呕），嘴里还老涌清口水？'
}
