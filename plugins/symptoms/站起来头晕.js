module.exports = {
  name: '站起来头晕',
  ask: '是不是站起来头晕',
  trigger(text) { return ['一站起来就晕', '起立就头晕', '蹲下起来发晕', '起身发黑发晕', '体位性头晕'].some(k => text.includes(k)) }
}
