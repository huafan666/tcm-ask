module.exports = {
  name: '腹部冷痛',
  trigger(text) { return ['腹部冷痛', '腹痛', '肚子痛', '肚子凉痛', '小腹冷痛', '肚子又冷又痛'].some(k => text.includes(k)) },
  ask: '是不是肚子是冷痛，用热水袋捂一捂、按一按会舒服些？'
}
