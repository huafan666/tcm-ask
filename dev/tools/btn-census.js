'use strict'
// 按钮普查：把平台（社区）前端里所有「能点的方块」数出来，按类型和比例分组
//   用法: node dev/tools/btn-census.js [--json]
//   统计口径：模板里每一次出现算一次渲染（循环模板另外标出倍数未知）
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..', '..')
const SCAN = [
  { dir: path.join(ROOT, 'platform', 'public'), tag: '平台' }
]

// 统计口径：单文件内正则扫描
const RE = {
  button: /<button\b[^>]*>/g,
  linkBtn: /<a\b[^>]*class="[^"]*\bbtn\b[^"]*"[^>]*>/g,
  navCta: /<button[^>]*id="nav-cta"/g,
  iconBtn: /class="icon-btn/g,
  tag: /class="tag\b/g,
  navItem: /class="nav-item/g,
  authTab: /class="auth-tab/g
}

function cls(tag) {
  const m = tag.match(/class="([^"]*)"/)
  return m ? m[1] : ''
}

function bucket(c) {
  const has = (...xs) => xs.some(x => c.split(/\s+/).includes(x))
  if (has('icon-btn')) return 'icon-btn（图标小按钮）'
  if (has('nav-cta')) return 'nav-cta（侧栏主 CTA · 印章式）'
  if (has('tag')) return 'tag（标签/筛选片）'
  if (has('auth-tab')) return 'auth-tab（登录页切换签）'
  if (has('nav-item')) return 'nav-item（左导航项）'
  if (has('btn-danger')) return 'btn-danger（危险操作 · 虚线框）'
  if (has('btn-primary')) return 'btn-primary（主操作 · 焦墨实心）'
  if (has('btn-ghost')) return 'btn-ghost（无框次按钮）'
  if (has('btn')) return 'btn（次操作 · 墨线框）'
  return '其它'
}

const counts = new Map()
const sizes = new Map()
const perFile = new Map()
let total = 0

function addFile(file, rel) {
  const src = fs.readFileSync(file, 'utf8')
  const local = []
  for (const m of src.matchAll(RE.button)) {
    const b = bucket(cls(m[0]))
    counts.set(b, (counts.get(b) || 0) + 1)
    const c = cls(m[0])
    const sz = c.includes('btn-sm') ? 'sm' : c.includes('btn-lg') ? 'lg' : 'md'
    sizes.set(sz, (sizes.get(sz) || 0) + 1)
    local.push(b)
    total++
  }
  for (const m of src.matchAll(RE.linkBtn)) {
    const c = cls(m[0])
    const b = c.includes('btn-primary') ? 'a.btn-primary（链接式主按钮）' : 'a.btn（链接式次按钮）'
    counts.set(b, (counts.get(b) || 0) + 1)
    local.push(b)
    total++
  }
  for (const m of src.matchAll(RE.tag)) {
    counts.set('tag（标签/筛选片）', (counts.get('tag（标签/筛选片）') || 0) + 1); local.push('tag'); total++
  }
  for (const m of src.matchAll(RE.iconBtn)) {
    counts.set('icon-btn（图标小按钮）', (counts.get('icon-btn（图标小按钮）') || 0) + 1); local.push('icon-btn'); total++
  }
  for (const m of src.matchAll(RE.navItem)) {
    counts.set('nav-item（左导航项）', (counts.get('nav-item（左导航项）') || 0) + 1); local.push('nav-item'); total++
  }
  for (const m of src.matchAll(RE.authTab)) {
    counts.set('auth-tab（登录页切换签）', (counts.get('auth-tab（登录页切换签）') || 0) + 1); local.push('auth-tab'); total++
  }
  if (local.length) perFile.set(rel, local.length)
}

for (const s of SCAN) {
  const stack = [s.dir]
  while (stack.length) {
    const dir = stack.pop()
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) { stack.push(abs); continue }
      if (!/\.(js|html)$/.test(e.name)) continue
      addFile(abs, path.relative(ROOT, abs).replace(/\\/g, '/'))
    }
  }
}

// 只统计「模板里真出现的按钮」，循环模板标记
const loopFiles = new Set()
for (const s of SCAN) {
  const stack = [s.dir]
  while (stack.length) {
    const dir = stack.pop()
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules') continue
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) { stack.push(abs); continue }
      if (!/\.(js|html)$/.test(e.name)) continue
      const src = fs.readFileSync(abs, 'utf8')
      if (/\.map\(\s*[a-zA-Z_$][\w$]*\s*=>\s*`[\s\S]{0,600}?<button/.test(src)) loopFiles.add(path.relative(ROOT, abs).replace(/\\/g, '/'))
    }
  }
}

const rows = [...counts.entries()].sort((a, b) => b[1] - a[1])
const pct = n => (total ? (n / total * 100).toFixed(1) + '%' : '0%')

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ total, rows, sizes: [...sizes], perFile: [...perFile], loopFiles: [...loopFiles] }, null, 2))
} else {
  console.log('\n按钮普查（平台前端 · 模板计数）')
  console.log('总计：' + total + ' 处\n')
  for (const [k, v] of rows) console.log(String(v).padStart(4) + '  ' + pct(v).padStart(6) + '  ' + k)
  console.log('\n尺寸：' + [...sizes.entries()].map(([k, v]) => k + '=' + v).join('  '))
  console.log('\n按文件：')
  for (const [k, v] of [...perFile.entries()].sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(4) + '  ' + k)
  console.log('\n含循环模板（实际渲染更多）的文件：')
  for (const f of loopFiles) console.log('  · ' + f)
  console.log('')
}
