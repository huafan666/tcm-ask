// dev/public/js/skin.js
// ============================================================
// 画布外观模块：一套皮肤 = 一组 CSS 变量 + 一张壁纸
//   · 默认「水墨 · 浓墨」（黑底白墨）；也可以换成更深的纯黑、或灰墨
//   · 换壁纸只替换 --wallpaper，节点框/面板框的尺寸圆角完全不变
//   · 设置只存本机 localStorage
// ============================================================

const LS_SKIN = 'tcm.devSkin'
const LS_WP = 'tcm.devWallpaper'
const LS_WP_OP = 'tcm.devWallpaperOpacity'

export const SKINS = [
  {
    id: 'ink',
    label: '水墨 · 浓墨',
    desc: '黑底白墨（默认）',
    tokens: {},
    wallpaperOpacity: 0.12
  },
  {
    id: 'ink-black',
    label: '水墨 · 纯黑',
    desc: '纯黑底，最沉',
    tokens: {
      '--bg': '#000000', '--bg-canvas': '#000000', '--panel': '#0a0a0a', '--card': '#111111',
      '--input': '#080808', '--text': '#f5f5f5', '--text-2': '#a0a0a0', '--text-3': '#808080'
    },
    wallpaperOpacity: 0.10
  },
  {
    id: 'ink-gray',
    label: '水墨 · 灰墨',
    desc: '稍亮一点的灰底，白天不闷',
    tokens: {
      '--bg': '#171717', '--bg-canvas': '#131313', '--panel': '#1e1e1e', '--card': '#252525',
      '--input': '#1a1a1a', '--text': '#f0f0f0', '--text-2': '#b0b0b0', '--text-3': '#8e8e8e',
      '--border': 'rgba(255,255,255,.12)', '--border-strong': 'rgba(255,255,255,.2)'
    },
    wallpaperOpacity: 0.14
  }
]

function read(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v } catch (_) { return d } }
function write(k, v) { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch (_) {} }

export function currentSkinId() {
  const id = read(LS_SKIN, 'ink')
  return SKINS.some(s => s.id === id) ? id : 'ink'
}
export function currentSkin() { return SKINS.find(s => s.id === currentSkinId()) || SKINS[0] }
export function currentWallpaper() { return read(LS_WP, '') || '' }
export function currentWallpaperOpacity() {
  const n = Number(read(LS_WP_OP, ''))
  return Number.isFinite(n) ? n : currentSkin().wallpaperOpacity
}

export function applySkin(id) {
  const skin = SKINS.find(s => s.id === id) || SKINS[0]
  write(LS_SKIN, skin.id)
  let el = document.querySelector('#tcm-dev-skin')  // 动态创建的 <style>，不是页面里的静态元素
  if (!el) { el = document.createElement('style'); el.id = 'tcm-dev-skin'; document.head.appendChild(el) }
  el.textContent = ':root{' + Object.entries(skin.tokens).map(([k, v]) => k + ':' + v).join(';') + '}'
  if (!read(LS_WP_OP, '')) applyWallpaperOpacity(skin.wallpaperOpacity)
  document.documentElement.dataset.inkSkin = skin.id
  return skin
}

export function applyWallpaper(url) {
  write(LS_WP, url || '')
  document.documentElement.style.setProperty('--wallpaper', url ? `url("${url}")` : 'none')
}

export function applyWallpaperOpacity(op) {
  const n = Math.max(0, Math.min(1, Number(op)))
  write(LS_WP_OP, String(n))
  document.documentElement.style.setProperty('--wallpaper-opacity', String(n))
}

export function resetAppearance() {
  [LS_SKIN, LS_WP, LS_WP_OP].forEach(k => write(k, null))
  applySkin('ink')
  applyWallpaper('')
  applyWallpaperOpacity(SKINS[0].wallpaperOpacity)
}

/** 读图 + 压缩（壁纸放 localStorage，别撑爆配额） */
export function fileToWallpaper(file, maxSide = 1920) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('没有选文件'))
    if (!/^image\//.test(file.type)) return reject(new Error('请选择图片文件'))
    const r = new FileReader()
    r.onerror = () => reject(new Error('读取失败'))
    r.onload = () => {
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
      img.src = String(r.result || '')
    }
    r.readAsDataURL(file)
  })
}

export function bootSkin() {
  applySkin(currentSkinId())
  applyWallpaper(currentWallpaper())
  applyWallpaperOpacity(currentWallpaperOpacity())
}
