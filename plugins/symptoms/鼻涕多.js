module.exports = {
  name: '鼻涕多',
  ask: '是不是鼻涕很多，不需要特别多，就是反正有鼻涕',
  trigger(text) { return ['流鼻涕', '鼻涕多是清稀的', '清鼻涕', '鼻涕一直流', '鼻涕擤不完'].some(k => text.includes(k)) }
}
