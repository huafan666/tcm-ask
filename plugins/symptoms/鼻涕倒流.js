module.exports = {
  name: '鼻涕倒流',
  ask: '是不是鼻涕容易倒流回嗓子',
  trigger(text) { return ['鼻涕往咽喉流', '鼻涕从后面流', '倒吸鼻涕', '鼻涕往嗓子里淌', '鼻涕倒流到嗓子'].some(k => text.includes(k)) }
}
