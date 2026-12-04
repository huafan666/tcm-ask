module.exports = {
  name: '脉浮',
  kind: 'pulse',
  trigger(text) { return ['脉浮', '浮脉', '脉轻按就有', '一搭手就摸到脉'].some(k => text.includes(k)) },
  ask: '是不是有人给你把过脉，说脉浮在表面、轻轻一摸就摸到（脉浮）？'
}
