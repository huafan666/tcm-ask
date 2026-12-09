module.exports = {
  name: '小便少',
  trigger(text) { return ['小便不多'].some(k => text.includes(k)) },
  ask: '是不是小便比平时少，不考虑季节的问题（夏天的小便少一些正常的），就是每天可能只有一次或者两次，还有点黄'
}
