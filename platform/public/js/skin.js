// platform/public/js/skin.js
// ============================================================
// 外观（皮肤）模块：一套皮肤 = 一组 CSS 变量 + 一张壁纸
//   · 每个页面只要 import 这个文件，就会自动套用上次选的外观（壁纸也一起）
//   · 换壁纸只是换 --wallpaper，卡片/边框/圆角这些「框」是统一的，不会变形
//   · 全部存在 localStorage，不动数据库；换设备各管各的
// ============================================================

const LS_SKIN = 'tcm.skin'
const LS_WP = 'tcm.wallpaper'
const LS_WP_OP = 'tcm.wallpaperOpacity'

// 一套皮肤 = 一组变量。键名和 app.css 的 :root 完全对应，所以覆盖是无缝的
export const SKINS = [
  {
    id: 'ink',
    label: '水墨 · 黑白',
    desc: '纯黑白，最安静',
    tokens: {
      '--bg': '#ffffff', '--paper': '#ffffff', '--paper-2': '#f6f6f6',
      '--card': '#ffffff', '--ink': '#111111', '--ink-2': '#3f3f3f', '--ink-3': '#767676',
      '--line': '#e3e3e3', '--line-soft': '#efefef',
      '--seal': '#111111', '--seal-soft': '#f0f0f0', '--ink-blue': '#111111'
    },
    wallpaperOpacity: 0.10
  },
  {
    id: 'ink-paper',
    label: '水墨 · 旧纸',
    desc: '带一点旧纸的暖灰（不刺眼）',
    tokens: {
      '--bg': '#f7f5f0', '--paper': '#f7f5f0', '--paper-2': '#efece4',
      '--card': '#fffdf8', '--ink': '#141414', '--ink-2': '#454545', '--ink-3': '#7b7b7b',
      '--line': '#dedad0', '--line-soft': '#ebe7de',
      '--seal': '#141414', '--seal-soft': '#efebe3', '--ink-blue': '#141414'
    },
    wallpaperOpacity: 0.14
  },
  {
    id: 'ink-night',
    label: '水墨 · 夜',
    desc: '黑底白墨，晚上看不刺眼',
    tokens: {
      '--bg': '#0d0d0d', '--paper': '#0d0d0d', '--paper-2': '#161616',
      '--card': '#171717', '--ink': '#f0f0f0', '--ink-2': '#b4b4b4', '--ink-3': '#8a8a8a',
      '--line': '#2a2a2a', '--line-soft': '#222222',
      '--seal': '#ffffff', '--seal-soft': '#232323', '--ink-blue': '#e8e8e8'
    },
    wallpaperOpacity: 0.18
  }
]

export function listSkins() { return SKINS.slice() }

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
export function currentWallpaper() {
  return read(LS_WP, '') || ''
}
export function currentWallpaperOpacity() {
  const n = Number(read(LS_WP_OP, ''))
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
  if (!read(LS_WP_OP, '')) applyWallpaperOpacity(skin.wallpaperOpacity)
  document.documentElement.dataset.skin = skin.id
  return skin
}

/** 换壁纸：dataUrl 或 URL；传空 = 去掉壁纸 */
export function applyWallpaper(url) {
  write(LS_WP, url || '')
  const v = url ? `url("${url}")` : 'none'
  document.documentElement.style.setProperty('--wallpaper', v)
}

export function applyWallpaperOpacity(op) {
  const n = Math.max(0, Math.min(1, Number(op)))
  write(LS_WP_OP, String(n))
  document.documentElement.style.setProperty('--wallpaper-opacity', String(n))
}

/** 恢复默认：黑白水墨 + 无壁纸 */
export function resetAppearance() {
  applySkin('ink')
  applyWallpaper('')
  applyWallpaperOpacity(SKINS[0].wallpaperOpacity)
}

// 读图 → 控制体积（壁纸放 localStorage，别撑爆配额：压到长边 1920、jpeg 0.82）
export function fileToWallpaper(file, maxSide = 1920) {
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
        const out = c.toDataURL('image/jpeg', 0.82)
        if (out.length > 4.5 * 1024 * 1024) return reject(new Error('图片太大，换一张小一点的'))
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
}
