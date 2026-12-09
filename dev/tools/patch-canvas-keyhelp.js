'use strict'
// 一次性补丁：把画布的「左下角操作提示层」整段删掉，只留外观按钮的接线
const fs = require('node:fs')
const path = require('node:path')

const file = path.join(__dirname, '..', '..', 'dev', 'public', 'js', 'app.js')
const src = fs.readFileSync(file, 'utf8')

const START_KEY = '// 操作提示层：常驻左下角'
const END_KEY = '// 外观：换皮肤'

const sIdx = src.indexOf(START_KEY)
const eIdx = src.indexOf(END_KEY)
if (sIdx < 0 || eIdx < 0 || eIdx < sIdx) { console.error('anchor not found', sIdx, eIdx); process.exit(1) }

// 往前退到那行 // ---- 分隔线
const before = src.lastIndexOf('// -------', sIdx)
// 往后从 END_KEY 所在行再往前退到它的分隔线
const endLineStart = src.lastIndexOf('// -------', eIdx)

const NEW = `// ------------------------------------------------------------
// 外观按钮接线（画布的左下角常驻按键提示已经去掉，提示就在画布下方的 hint 里）
// ------------------------------------------------------------
function wireAppearance() {
  const ap = document.getElementById('btn-appearance')
  if (ap) ap.addEventListener('click', openAppearanceDialog)
}

`

const out = src.slice(0, before) + NEW + src.slice(endLineStart)
fs.writeFileSync(file, out, 'utf8')
console.log('删掉操作提示层，替换成 wireAppearance；文件行数', out.split('\n').length)
