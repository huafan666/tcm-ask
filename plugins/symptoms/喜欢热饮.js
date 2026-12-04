module.exports = {
  name: '喜欢热饮',
  ask: '是不是喜欢热饮，而且同时不喜欢和凉的，不是出于不敢喝，而是本能就想和热的',
  trigger(text) { return ['爱喝热水', '喜欢喝热的', '喝热的舒服', '怕喝凉水', '喝凉的就难受'].some(k => text.includes(k)) }
}
