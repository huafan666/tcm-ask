module.exports = {
  name: '下坠',
  trigger(text) { return ['下坠痛', '下坠感', '坠得慌', '往下坠', '小腹往下坠'].some(k => text.includes(k)) },
  ask: '是不是感觉肚子、肛门或下面有往下坠的感觉？'
}
