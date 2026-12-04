module.exports = {
  name: '心下痞(但满不痛、按之濡)',
  kind: 'symptom',
  trigger(text) { return ['心下痞', '心下满不痛', '但满不痛', '按之濡', '心下堵但不痛', '胃脘胀但不疼', '心口堵但不痛', '胃脘按着软还胀'].some(k => text.includes(k)) },
  negate(text) { return ['心下硬痛'].some(k => text.includes(k)) },
  ask: '是不是心口（胃这块）胀满发堵，但按下去软软的、不痛（心下痞）？'
}

