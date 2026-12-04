module.exports = {
  name: '乳房肿块',
  trigger(text) { return ['乳房肿块', '乳癌', '乳腺结节', '乳房有硬块', '乳房结节', '摸到乳中块'].some(k => text.includes(k)) },
  ask: '是不是乳房里摸到肿块、结节？'
}
