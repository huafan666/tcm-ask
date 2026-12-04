// dev/public/js/layout.js
// 三栏自动布局：左 = 输入层（症状 / 症状筛选组 / 脉象）｜中 = 证候｜右 = 方剂
//   · 每一栏内按**拼音 A→Z** 排，找东西有固定顺序
//   · 输入层有 300 多个节点，一栏排到底会有 2 万多像素高，所以每 40 个折一栏
//     —— 左侧仍然是一整块「症状区」，只是里面分成几条并排的竖列
//   · 不再按「依赖深度」分列：证候依赖证候时也不许往右飘，三栏边界永远清楚

// 卡片高度：中文名 / mode 标记 / 徽标行 三行必须各有独立行距，不能相互压住
export const NODE_H = 70
export const COL_GAP = 120        // 同一个小区域内，栏与栏的横向间距
export const ROW_GAP = 26         // 栏内行距
export const WRAP_PER_COL = 40    // 每栏最多放多少个节点（三栏都按这个折，否则方剂那一栏会 2.7 万像素高）
export const BAND_GAP = 220       // 三个大区域（输入层 / 证候 / 方剂）之间的额外间距

const collator = new Intl.Collator('zh-Hans-u-co-pinyin', { numeric: true })

// 每个节点归到哪一栏
export const BAND = { symptom_group: 0, symptom: 0, pulse: 0, summary: 1, formula: 2 }
export const BAND_LABEL = ['输入层（症状 / 筛选组 / 脉象）', '证候', '方剂']

export function nodeWidth(node) {
  const t = node.title || node.name || ''
  const w = Math.max(24 + t.length * 15, 40 + String(node.name || '').length * 7.2, 130)
  return Math.min(260, Math.round(w))
}

export function nodeSize(node) {
  return { w: nodeWidth(node), h: NODE_H }
}

/** 计算每个节点的层号（0 = 最底层输入）——只用于「条文反向」等分析，不再决定画布列 */
export function computeDepths(nodes) {
  const byName = new Map(nodes.map(n => [n.name, n]))
  const depth = new Map()
  const visiting = new Set()

  function d(name) {
    if (depth.has(name)) return depth.get(name)
    const n = byName.get(name)
    if (!n) return 0
    if (visiting.has(name)) return 0          // 循环保护
    visiting.add(name)
    let best = 0
    for (const p of n.needs || []) {
      for (const c of p) {
        if (!byName.get(c.ref)) continue
        best = Math.max(best, d(c.ref) + 1)
      }
    }
    visiting.delete(name)
    depth.set(name, best)
    return best
  }
  for (const n of nodes) d(n.name)
  return depth
}

/**
 * 生成布局。existing 里有位置的节点会被保留（除非 force）。
 * 返回 { nodes: {name:{x,y}}, width, height, columns }
 */
export function autoLayout(nodes, existing, opts) {
  const o = opts || {}
  const force = !!o.force
  const keep = existing || {}

  // 1) 分三栏
  const bands = [[], [], []]
  for (const n of nodes) bands[BAND[n.kind] != null ? BAND[n.kind] : 0].push(n)

  // 2) 栏内按拼音排
  for (const band of bands) {
    band.sort((a, b) => collator.compare(String(a.title || a.name || ''), String(b.title || b.name || '')))
  }

  // 3) 每个区域都按 WRAP_PER_COL 折栏（否则 282 个方剂挤成一列 = 2.7 万像素高）
  const columns = []
  for (let b = 0; b <= 2; b++) {
    for (let i = 0; i < bands[b].length; i += WRAP_PER_COL) {
      const items = bands[b].slice(i, i + WRAP_PER_COL)
      columns.push({ band: b, length: items.length, items })
    }
  }

  // 4) 落坐标：区域之间留更大的空，视觉上分得清「症状区 / 证候区 / 方剂区」
  const out = {}
  let maxX = 0
  let maxY = 0
  let x = 80
  let lastBand = null
  for (const col of columns) {
    if (lastBand !== null && col.band !== lastBand) x += BAND_GAP - COL_GAP
    lastBand = col.band
    const colW = Math.max(...col.items.map(nodeWidth), 130)
    let y = 90
    for (const n of col.items) {
      if (!force && keep[n.name]) {
        out[n.name] = { x: keep[n.name].x, y: keep[n.name].y }
      } else {
        out[n.name] = { x, y }
        y += NODE_H + ROW_GAP
      }
      maxX = Math.max(maxX, out[n.name].x + nodeWidth(n))
      maxY = Math.max(maxY, out[n.name].y + NODE_H)
    }
    x += colW + COL_GAP
  }

  return { nodes: out, width: maxX + 200, height: maxY + 200, columns: columns.map(c => ({ band: c.band, count: c.length })) }
}

/** 以某个节点为中心，取 N 跳内的节点集合（含上下游） */
export function neighborhood(startNames, nodes, depth) {
  const byName = new Map(nodes.map(n => [n.name, n]))
  const depsOf = new Map()     // name -> [它依赖的]
  const usersOf = new Map()    // name -> [依赖它的]
  for (const n of nodes) {
    const d = []
    for (const p of n.needs || []) for (const c of p) d.push(c.ref)
    depsOf.set(n.name, d)
    for (const r of d) {
      if (!usersOf.has(r)) usersOf.set(r, [])
      usersOf.get(r).push(n.name)
    }
  }
  const vis = new Set()
  let frontier = [...startNames]
  frontier.forEach(x => vis.add(x))
  for (let step = 0; step < depth; step++) {
    const next = []
    for (const x of frontier) {
      for (const y of (depsOf.get(x) || [])) if (!vis.has(y)) { vis.add(y); next.push(y) }
      for (const y of (usersOf.get(x) || [])) if (!vis.has(y)) { vis.add(y); next.push(y) }
    }
    if (!next.length) break
    frontier = next
  }
  // 只保留存在的
  return new Set([...vis].filter(n => byName.has(n)))
}
