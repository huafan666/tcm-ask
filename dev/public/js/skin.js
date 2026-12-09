// dev/public/js/skin.js
// ============================================================
// 画布外观模块：一套皮肤 = 一组 CSS 变量 + 一张背景图
//   · 默认「水墨 · 浓墨」（黑底白墨）；也可以换成纯黑、灰墨
//   · 换的只是「纸色」和「背景图」；节点框/面板框的尺寸圆角完全不变
//   · 背景图三处来源（和平台完全一样的规矩）：
//       1. 内置水墨   /p/assets/ink/default/        （进仓库）
//       2. 自己的图   platform/data/ink/            （不进仓库，多大都行）
//       3. 本机上传                                  （存浏览器，不落盘）
//   · 画布是深色界面，所以内置背景用「白墨」那一组（不是把图做负片！）
//   · 层次：html 铺底色 → html::before 叠背景图 → body（透明）在上面
// ============================================================

const LS_SKIN = 'tcm.devSkin'
const LS_WP = 'tcm.devWallpaper'
const LS_WP_OP = 'tcm.devWallpaperOpacity'
const LS_PANEL = 'tcm.devPanelAlpha'

export const SKINS = [
  { id: 'ink', label: '水墨 · 浓墨', desc: '黑底白墨（默认）', tokens: {}, wallpaperOpacity: 0.6, invert: 0, panelAlpha: 0.62 },
  {
    id: 'ink-black',
    label: '水墨 · 纯黑',
    desc: '纯黑底，最沉',
    tokens: {
      '--bg': '#000000', '--bg-canvas': '#000000', '--bg-rgb': '0,0,0', '--panel-rgb': '10,10,10', '--card-rgb': '17,17,17', '--panel': '#0a0a0a', '--card': '#111111',
      '--input': '#080808', '--text': '#f5f5f5', '--text-2': '#a0a0a0', '--text-3': '#808080'
    },
    wallpaperOpacity: 0.62,
    invert: 0,
    panelAlpha: 0.64
  },
  {
    id: 'ink-gray',
    label: '水墨 · 灰墨',
    desc: '稍亮一点的灰底，白天不闷',
    tokens: {
      '--bg': '#171717', '--bg-canvas': '#131313', '--bg-rgb': '23,23,23', '--panel-rgb': '30,30,30', '--card-rgb': '37,37,37', '--panel': '#1e1e1e', '--card': '#252525',
      '--input': '#1a1a1a', '--text': '#f0f0f0', '--text-2': '#b0b0b0', '--text-3': '#8e8e8e',
      '--border': 'rgba(255,255,255,.12)', '--border-strong': 'rgba(255,255,255,.2)'
    },
    wallpaperOpacity: 0.58,
    invert: 0,
    panelAlpha: 0.6
  }
]

// 内置水墨：画布是深色界面，用「白墨」那一组（墨色反过来画，不是把照片做负片）
export const DEFAULT_BACKGROUNDS = [
  { label: '晕染', url: '/p/assets/ink/light/' + encodeURIComponent('晕染.svg') },
  { label: '远山', url: '/p/assets/ink/light/' + encodeURIComponent('远山.svg') },
  { label: '泼点', url: '/p/assets/ink/light/' + encodeURIComponent('泼点.svg') },
  { label: '兰竹', url: '/p/assets/ink/light/' + encodeURIComponent('兰竹.svg') }
]

function read(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v } catch (_) { return d } }
function write(k, v) { try { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch (_) {} }

export function currentSkinId() {
  const id = read(LS_SKIN, 'ink')
  return SKINS.some(s => s.id === id) ? id : 'ink'
}
export function currentSkin() { return SKINS.find(s => s.id === currentSkinId()) || SKINS[0] }

/** 第一次用（或老版本留下的空串）默认给「晕染」；明确点过「不用背景」才真不用 */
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

export function applySkin(id) {
  const skin = SKINS.find(s => s.id === id) || SKINS[0]
  write(LS_SKIN, skin.id)
  let el = document.querySelector('#tcm-dev-skin')  // 动态创建的 <style>，不是页面里的静态元素
  if (!el) { el = document.createElement('style'); el.id = 'tcm-dev-skin'; document.head.appendChild(el) }
  el.textContent = ':root{' + Object.entries(skin.tokens).map(([k, v]) => k + ':' + v).join(';') + '}'
  document.documentElement.style.setProperty('--wallpaper-invert', skin.invert ? '1' : '0')
  if (!read(LS_WP_OP, '')) applyWallpaperOpacity(skin.wallpaperOpacity)
  if (!read(LS_PANEL, '')) applyPanelAlpha(typeof skin.panelAlpha === 'number' ? skin.panelAlpha : 0.72)
  document.documentElement.dataset.inkSkin = skin.id
  return skin
}

export function applyWallpaper(url) {
  // 空串用 'none' 当哨兵存起来：这样才能区分「从没设过（走默认）」和「就是不要背景」
  write(LS_WP, url || 'none')
  document.documentElement.style.setProperty('--wallpaper', url ? `url("${url}")` : 'none')
}

export function applyWallpaperOpacity(op) {
  const n = Math.max(0, Math.min(1, Number(op)))
  write(LS_WP_OP, String(n))
  document.documentElement.style.setProperty('--wallpaper-opacity', String(n))
}

/** 面板/工具条的透明度：0 = 全透（最飘），1 = 实心（最清楚） */
export function currentPanelAlpha() {
  const raw = read(LS_PANEL, '')
  if (raw !== '') {
    const n = Number(raw)
    if (Number.isFinite(n)) return n
  }
  const skin = currentSkin()
  return typeof skin.panelAlpha === 'number' ? skin.panelAlpha : 0.72
}
export function applyPanelAlpha(a) {
  const n = Math.max(0.08, Math.min(1, Number(a)))
  write(LS_PANEL, String(n))
  document.documentElement.style.setProperty('--panel-alpha', String(n))
}

/** 恢复默认：浓墨 + 内置「晕染」 */
export function resetAppearance() {
  [LS_SKIN, LS_WP, LS_WP_OP, LS_PANEL].forEach(k => write(k, null))
  applySkin('ink')
  applyWallpaper(DEFAULT_BACKGROUNDS[0].url)
  applyWallpaperOpacity(SKINS[0].wallpaperOpacity)
}

/** 列可选的背景图：内置 + 用户文件夹（和平台共用同一个接口） */
export async function listBackgrounds() {
  const fallback = { defaults: DEFAULT_BACKGROUNDS, user: [] }
  if (typeof fetch !== 'function') return fallback
  try {
    const r = await fetch('/api/appearance/assets', { credentials: 'same-origin' })
    const j = await r.json()
    if (!j || !j.ok) return fallback
    // 接口给的是平台那组「黑墨」，画布要换成同一批素材的「白墨」版本
    const toLight = u => String(u || '').replace('/assets/ink/default/', '/assets/ink/light/')
    const base = (j.defaults && j.defaults.length) ? j.defaults : DEFAULT_BACKGROUNDS
    return {
      defaults: base.map(d => ({ label: d.label, url: toLight(d.url) })),
      user: j.user || []
    }
  } catch (_) { return fallback }
}

/** 读图 + 压缩（这种存 localStorage，别撑爆配额：长边 1280、jpeg 0.74） */
export function fileToWallpaper(file, maxSide = 1280) {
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
        const out = c.toDataURL('image/jpeg', 0.74)
        if (out.length > 2.5 * 1024 * 1024) {
          return reject(new Error('图片太大（>' + Math.round(out.length / 1024) + 'KB）。大图请直接放进 platform/data/ink/ 文件夹，那里不限体积'))
        }
        resolve(out)
      }
      img.src = String(r.result || '')
    }
    r.readAsDataURL(file)
  })
}

/** 图片真的能解开吗？解不开就兜回内置那张（老版本存过坏链接 / 删掉的图） */
function verifyWallpaper(url) {
  if (!url || typeof Image !== 'function') return
  const probe = new Image()
  probe.onerror = () => {
    const fallback = DEFAULT_BACKGROUNDS[0].url
    if (url !== fallback) {
      write(LS_WP, fallback)
      applyWallpaper(fallback)
      applyWallpaperOpacity(currentWallpaperOpacity())
    }
  }
  probe.src = url
}

export function bootSkin() {
  applySkin(currentSkinId())
  const wp = currentWallpaper()
  applyWallpaper(wp)
  applyWallpaperOpacity(currentWallpaperOpacity())
  applyPanelAlpha(currentPanelAlpha())
  verifyWallpaper(wp)
  // 有些浏览器首屏会在样式表落地前就跑到这里，隔一帧再套一次，保证一定画上去
  try { setTimeout(() => { applyWallpaper(currentWallpaper()); applyWallpaperOpacity(currentWallpaperOpacity()) }, 260) } catch (_) {}
}
