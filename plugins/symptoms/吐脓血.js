module.exports = {
  name: '吐脓血',
  trigger(text) { return ['吐脓', '吐脓血', '唾脓血', '咳脓血', '咳出脓血', '痰里带脓', '吐的东西带脓', '咳血带脓', '吐脓带血', '痰里有脓血'].some(k => text.includes(k)) },
  ask: '是不是吐出来的东西带血又带脓？'
}
