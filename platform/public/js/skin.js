// platform/public/js/skin.js
// ============================================================
// 外观（水墨）模块：一套皮肤 = 一组 CSS 变量 + 一张背景图
//   · 每个页面都经由 shell.js 调用 bootSkin()，自动套用上次选的外观
//   · 换的只是「纸色」和「背景图」；卡片 / 弹层 / 按钮这些「框」是同一套，
//     换背景不会让任何框变形（框的规则全在 app.css 里）
//   · 背景图三选一：内置水墨（/p/assets/ink/default/）· 用户文件夹（/p/ink-user/）
//     · 本机上传（存 localStorage，不落盘、不入库）
//   · 层次：html 铺纸 → html::before 叠背景图 → body（透明）在上面
// ============================================================

const LS_SKIN = 'tcm.skin'
const LS_WP = 'tcm.wallpaper'
const LS_WP_OP = 'tcm.wallpaperOpacity'
const LS_CARD = 'tcm.cardAlpha'
const LS_BTN = 'tcm.btnStyle'

// 按钮皮肤三选一：改的是「按钮长什么样」，不动布局、不动尺寸
export const BUTTON_STYLES = [
  { id: 'seal', label: '印面', desc: '纸底 + 双墨框，像盖的一方朱文印（默认）' },
  { id: 'line', label: '单线', desc: '只有一圈细墨线，最轻最干净' },
  { id: 'wash', label: '淡墨', desc: '一层淡墨打底，不空也不黑' }
]

// 一套皮肤 = 一组变量，键名和 app.css 的 :root 对应，覆盖是无缝的
export const SKINS = [
  {
    id: 'ink',
    label: '水墨 · 白',
    desc: '宣纸白底，墨色最正',
    tokens: {
      '--paper': '#fcfbf7', '--paper-2': '#f4f3ee', '--paper-3': '#eceae4',
      '--card-rgb': '255,254,251', '--card-solid': '#fffefb', '--card-alpha': '.68',
      '--ink': '#141414', '--ink-2': '#3a3a3c', '--ink-3': '#6b6c6e', '--ink-4': '#9a9b9d', '--ink-5': '#c9c9c7',
      '--line': 'rgba(20,20,20,.16)', '--line-soft': 'rgba(20,20,20,.09)', '--line-strong': 'rgba(20,20,20,.46)',
      '--wash': 'rgba(20,20,20,.05)', '--wash-2': 'rgba(20,20,20,.09)',
      '--paper-rgb': '252,251,247', '--ink-rgb': '20,20,20'
    },
    wallpaperOpacity: 0.62,
    invert: 0
  },
  {
    id: 'ink-mist',
    label: '水墨 · 雾',
    desc: '冷一点的纸，墨更沉，适合白天看',
    tokens: {
      '--paper': '#f4f5f5', '--paper-2': '#ecedee', '--paper-3': '#e2e4e5',
      '--card-rgb': '251,251,252', '--card-solid': '#fbfbfc', '--card-alpha': '.62',
      '--ink': '#101316', '--ink-2': '#33383c', '--ink-3': '#63696d', '--ink-4': '#949a9e', '--ink-5': '#c3c7ca',
      '--line': 'rgba(16,19,22,.18)', '--line-soft': 'rgba(16,19,22,.10)', '--line-strong': 'rgba(16,19,22,.48)',
      '--wash': 'rgba(16,19,22,.06)', '--wash-2': 'rgba(16,19,22,.10)',
      '--paper-rgb': '244,245,245', '--ink-rgb': '16,19,22'
    },
    wallpaperOpacity: 0.66,
    invert: 0
  },
  {
    id: 'ink-night',
    label: '水墨 · 夜',
    desc: '黑纸白墨，夜里看不刺眼（背景图自动反相）',
    tokens: {
      '--paper': '#0e0f10', '--paper-2': '#151718', '--paper-3': '#1e2124',
      '--card-rgb': '20,22,23', '--card-solid': '#141617', '--card-alpha': '.66',
      '--ink': '#ededed', '--ink-2': '#c2c4c6', '--ink-3': '#8e9295', '--ink-4': '#686c6f', '--ink-5': '#3a3d40',
      '--line': 'rgba(255,255,255,.20)', '--line-soft': 'rgba(255,255,255,.11)', '--line-strong': 'rgba(255,255,255,.52)',
      '--wash': 'rgba(255,255,255,.06)', '--wash-2': 'rgba(255,255,255,.11)',
      '--paper-rgb': '14,15,16', '--ink-rgb': '237,237,237'
    },
    wallpaperOpacity: 0.72,
    invert: 1
  }
]

// 内置水墨（仓库里真有这几个文件；接口拿不到时用这份兜底）
export const DEFAULT_BACKGROUNDS = [
  { label: '晕染', url: '/p/assets/ink/default/' + encodeURIComponent('晕染.svg') },
  { label: '远山', url: '/p/assets/ink/default/' + encodeURIComponent('远山.svg') },
  { label: '泼点', url: '/p/assets/ink/default/' + encodeURIComponent('泼点.svg') },
  { label: '兰竹', url: '/p/assets/ink/default/' + encodeURIComponent('兰竹.svg') }
]

function read(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v } catch (_) { return fallback }
}
function write(key, v) {
  try { if (v === null || v === undefined) localStorage.removeItem(key); else localStorage.setItem(key, v) } catch (_) {}
}

export function currentSkinId() {
  const id = read(LS_SKIN, 'ink')
  return SKINS.some(s => s.id === id) ? id : 'ink'
}
export function currentSkin() {
  return SKINS.find(s => s.id === currentSkinId()) || SKINS[0]
}
/** 当前背景图；从没设过（或老版本留下的空串）默认给「晕染」，明确点过「不用背景」才是真不用 */
export function currentWallpaper() {
  const raw = read(LS_WP, null)
  if (raw === null || raw === '') return DEFAULT_BACKGROUNDS[0].url
  if (raw === 'none') return ''
  return raw
}
export function currentWallpaperOpacity() {
  const raw = read(LS_WP_OP, '')
  if (raw === '') return currentSkin().wallpaperOpacity
  const n = Number(raw)
  return Number.isFinite(n) ? n : currentSkin().wallpaperOpacity
}

/** 把一套皮肤的变量写进一个 <style>，覆盖 app.css 的 :root */
export function applySkin(id) {
  const skin = SKINS.find(s => s.id === id) || SKINS[0]
  write(LS_SKIN, skin.id)
  let el = document.getElementById('tcm-skin-vars')
  if (!el) {
    el = document.createElement('style')
    el.id = 'tcm-skin-vars'
    document.head.appendChild(el)
  }
  el.textContent = ':root{' + Object.entries(skin.tokens).map(([k, v]) => k + ':' + v).join(';') + '}'
  document.documentElement.style.setProperty('--wallpaper-invert', skin.invert ? '1' : '0')
  if (!read(LS_WP_OP, '')) applyWallpaperOpacity(skin.wallpaperOpacity)
  if (!read(LS_CARD, '')) applyCardAlpha(skin.tokens['--card-alpha'])
  document.documentElement.dataset.inkSkin = skin.id
  return skin
}

/** 换背景图：可以是 /p/... 路径，也可以是上传得到的 data URL；传空 = 不用背景图 */
export function applyWallpaper(url) {
  // 空串用 'none' 当哨兵存起来：区分「从没设过（走默认）」和「就是不要背景」
  write(LS_WP, url || 'none')
  const v = url ? `url("${url}")` : 'none'
  document.documentElement.style.setProperty('--wallpaper', v)
  document.documentElement.classList.toggle('has-wallpaper', !!url)
}

export function applyWallpaperOpacity(op) {
  const n = Math.max(0, Math.min(1, Number(op)))
  write(LS_WP_OP, String(n))
  document.documentElement.style.setProperty('--wallpaper-opacity', String(n))
}

/** 框底的白度：0 = 完全透明（背景图直接透出来），1 = 实心纸。默认跟皮肤走 */
export function currentCardAlpha() {
  const raw = read(LS_CARD, '')
  if (raw !== '') {
    const n = Number(raw)
    if (Number.isFinite(n)) return n
  }
  return Number(currentSkin().tokens['--card-alpha']) || 0.68
}
export function applyCardAlpha(a) {
  const n = Math.max(0, Math.min(1, Number(a)))
  write(LS_CARD, String(n))
  document.documentElement.style.setProperty('--card-alpha', String(n))
}

/** 按钮皮肤：seal（双框印面）/ line（单线）/ wash（淡墨） */
export function currentBtnStyle() {
  const id = read(LS_BTN, 'seal')
  return BUTTON_STYLES.some(s => s.id === id) ? id : 'seal'
}
export function applyBtnStyle(id) {
  const style = BUTTON_STYLES.find(s => s.id === id) || BUTTON_STYLES[0]
  write(LS_BTN, style.id)
  document.documentElement.dataset.btnStyle = style.id
  return style
}

/** 恢复默认：水墨 · 白 + 内置「晕染」+ 印面按钮 */
export function resetAppearance() {
  write(LS_WP_OP, '')
  write(LS_CARD, '')
  write(LS_BTN, '')
  applySkin('ink')
  applyWallpaper(DEFAULT_BACKGROUNDS[0].url)
  applyWallpaperOpacity(SKINS[0].wallpaperOpacity)
  applyCardAlpha(SKINS[0].tokens['--card-alpha'])
  applyBtnStyle('seal')
}

/** 列可选的背景图：内置 + 用户文件夹（这两个文件夹都不需要上传，放进去就出现） */
export async function listBackgrounds() {
  const fallback = { defaults: DEFAULT_BACKGROUNDS, user: [] }
  if (typeof fetch !== 'function') return fallback
  try {
    const r = await fetch('/api/appearance/assets', { credentials: 'same-origin' })
    const j = await r.json()
    if (!j || !j.ok) return fallback
    const defaults = (j.defaults && j.defaults.length) ? j.defaults : DEFAULT_BACKGROUNDS
    return { defaults, user: j.user || [] }
  } catch (_) { return fallback }
}

// 读图 → 控制体积（这种存 localStorage，别撑爆配额：压到长边 1280、jpeg 0.74）
export function fileToWallpaper(file, maxSide = 1280) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('没有选文件'))
    if (!/^image\//.test(file.type)) return reject(new Error('请选择图片文件'))
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取失败'))
    reader.onload = () => {
      const src = String(reader.result || '')
      const img = new Image()
      img.onerror = () => reject(new Error('这张图解不开'))
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(img.width * scale))
        c.height = Math.max(1, Math.round(img.height * scale))
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        const out = c.toDataURL('image/jpeg', 0.74)
        if (out.length > 2.5 * 1024 * 1024) {
          return reject(new Error('图片太大（>' + Math.round(out.length / 1024) + 'KB）。大图请直接放进 platform/data/ink/ 文件夹，那里不限体积'))
        }
        resolve(out)
      }
      img.src = src
    }
    reader.readAsDataURL(file)
  })
}

/** 每个页面 import 时自动套用 */
export function bootSkin() {
  applySkin(currentSkinId())
  applyWallpaper(currentWallpaper())
  applyWallpaperOpacity(currentWallpaperOpacity())
  applyCardAlpha(currentCardAlpha())
  applyBtnStyle(currentBtnStyle())
}
