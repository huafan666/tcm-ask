// platform/public/js/settings.js
// 每个账号自己的大模型 API 配置（默认 DeepSeek，服务端加密保存）+ 外观（皮肤 / 壁纸）
import { api } from './api.js'
import { bootShell, esc, timeAgo, toast, $ } from './shell.js'
import {
  SKINS, BUTTON_STYLES, DEFAULT_BACKGROUNDS,
  currentSkinId, currentWallpaper, currentWallpaperOpacity, currentCardAlpha, currentBtnStyle,
  applySkin, applyWallpaper, applyWallpaperOpacity, applyCardAlpha, applyBtnStyle, resetAppearance,
  fileToWallpaper, listBackgrounds
} from './skin.js'

const shell = await bootShell('settings', { requireLogin: true })
const user = shell.user

let cfg = null
try { cfg = (await api.llmConfig()).config } catch (e) { toast(e.message, 'err') }

const SOURCE_TEXT = {
  user: '<span class="badge badge-ok">正在用我的 Key</span>',
  server: '<span class="badge badge-soft">用服务器默认 Key</span>',
  none: '<span class="badge badge-no">未配置 · 纯规则辨证</span>'
}

function render() {
  const c = cfg || {}
  const models = (c.providers && c.providers[0] && c.providers[0].models) || ['deepseek-chat', 'deepseek-reasoner']
  const isCustomModel = c.model && !models.includes(c.model)

  $('#llm-slot').innerHTML = `
    <div class="card">
      <div class="spread" style="align-items:flex-start">
        <div>
          <h3>大模型 API 配置</h3>
          <div class="small muted" style="margin-top:4px">
            用来把病人口语整理成症状、把辨证结果解释成大白话。不配置也能问诊，只是没有 AI 解释。
          </div>
        </div>
        ${SOURCE_TEXT[c.source] || SOURCE_TEXT.none}
      </div>

      <div class="hr"></div>

      <div class="stack">
        <div class="field">
          <label class="label">服务商</label>
          <select class="select" id="f-provider" disabled>
            <option value="deepseek" selected>DeepSeek（推荐，deepseek-chat 最便宜）</option>
          </select>
          <div class="hint">目前只内置 DeepSeek；用中转/自建兼容接口时改下面的 Base URL 即可。</div>
        </div>

        <div class="field">
          <label class="label">API Key</label>
          <input class="input" id="f-key" type="password" autocomplete="off" spellcheck="false"
                 placeholder="${c.configured ? '已保存 ' + esc(c.keyMask) + '，留空表示不修改' : 'sk-...（去 platform.deepseek.com 申请）'}">
          <div class="hint">
            ${c.broken ? '<span style="color:#a8322a">之前的密文解不开了（可能换过主密钥），请重新填一次。</span>' : ''}
            加密后存在本机数据库，接口只返回掩码 <span class="mono">${esc(c.keyMask || '—')}</span>，任何人都读不到明文。
          </div>
        </div>

        <div class="field">
          <label class="label">Base URL</label>
          <input class="input" id="f-base" value="${esc(c.baseUrl || 'https://api.deepseek.com')}" spellcheck="false">
        </div>

        <div class="field">
          <label class="label">模型</label>
          <select class="select" id="f-model">
            ${models.map(m => `<option value="${m}" ${m === c.model ? 'selected' : ''}>${m}</option>`).join('')}
            <option value="__custom__" ${isCustomModel ? 'selected' : ''}>自定义…</option>
          </select>
          <input class="input ${isCustomModel ? '' : 'hidden'}" id="f-model-custom" value="${isCustomModel ? esc(c.model) : ''}"
                 placeholder="例如 deepseek-chat" style="margin-top:8px">
          <div class="hint">deepseek-chat 便宜够用；deepseek-reasoner 更强但更贵、更慢。</div>
        </div>

        <label class="row" style="cursor:pointer;user-select:none">
          <input type="checkbox" id="f-enabled" ${c.enabled ? 'checked' : ''}>
          <span class="small">启用（关掉后本次配置保留但不起作用）</span>
        </label>

        <div class="row-wrap" style="margin-top:4px">
          <button class="btn btn-primary" id="btn-save">保存</button>
          <button class="btn" id="btn-test">测试连接</button>
          ${c.configured ? '<button class="btn btn-danger" id="btn-clear">删除我的配置</button>' : ''}
          ${c.updatedAt ? `<span class="tiny dim">上次更新 ${timeAgo(c.updatedAt)}</span>` : ''}
        </div>

        <div id="test-result"></div>
      </div>
    </div>

    <div class="card">
      <h3 style="margin-bottom:10px">这套配置用在哪里</h3>
      <div class="small muted" style="line-height:1.9">
        · 问你自己的问诊会话用它（症状整理 + 结果解释 + 结论后的追问）。<br>
        · 别人登录他们的账号，用他们自己的配置，<b>彼此看不到、也用不到别人的 key</b>。<br>
        · 没配置的账号（含未登录访客）走纯规则辨证：问题照问、结论照出，只是没有 AI 解释。<br>
        · 费用记在你自己的 DeepSeek 账号上。
      </div>
      ${c.serverDefaultAvailable
        ? '<div class="hr"></div><div class="small muted">当前服务器开启了「.env 兜底」（<span class="mono">PLATFORM_ALLOW_ENV_LLM=1</span>）：没配 key 的账号会借用服务器那把 key。想彻底独立就别开这个开关。</div>'
        : '<div class="hr"></div><div class="small muted">服务器没有开启 .env 兜底，所以没配置 key 的账号一定不会调用大模型——「独立」是绝对的。</div>'}
    </div>`
  bind()
}

function currentModel() {
  const sel = $('#f-model').value
  if (sel !== '__custom__') return sel
  return $('#f-model-custom').value.trim()
}

function bind() {
  const sel = $('#f-model')
  sel.onchange = () => {
    const custom = $('#f-model-custom')
    custom.classList.toggle('hidden', sel.value !== '__custom__')
    if (sel.value === '__custom__') custom.focus()
  }

  $('#btn-save').onclick = async () => {
    const btn = $('#btn-save')
    btn.disabled = true
    try {
      const body = {
        provider: 'deepseek',
        baseUrl: $('#f-base').value.trim(),
        model: currentModel(),
        enabled: $('#f-enabled').checked
      }
      const key = $('#f-key').value.trim()
      if (key) body.apiKey = key
      const r = await api.llmSave(body)
      cfg = r.config
      toast('已保存', 'ok')
      render()
    } catch (e) {
      toast(e.message, 'err', 6000)
      btn.disabled = false
    }
  }

  $('#btn-test').onclick = async () => {
    const box = $('#test-result')
    box.innerHTML = '<div class="small muted">正在连接…</div>'
    try {
      const body = { baseUrl: $('#f-base').value.trim(), model: currentModel() }
      const key = $('#f-key').value.trim()
      if (key) body.apiKey = key
      const r = await api.llmTest(body)
      if (r.ok) {
        const models = (r.models || []).slice(0, 6).join('、')
        box.innerHTML = `<div class="badge badge-ok">连接成功 · ${r.ms}ms</div>
          ${models ? `<div class="tiny dim" style="margin-top:6px">可用模型：${esc(models)}</div>` : ''}`
      } else {
        box.innerHTML = `<div class="badge badge-no">连接失败</div>
          <div class="small" style="margin-top:6px;color:#a8322a">${esc(r.error || ('HTTP ' + r.status))}</div>`
      }
    } catch (e) {
      box.innerHTML = `<div class="badge badge-no">测试失败</div><div class="small" style="margin-top:6px;color:#a8322a">${esc(e.message)}</div>`
    }
  }

  const clearBtn = $('#btn-clear')
  if (clearBtn) clearBtn.onclick = async () => {
    if (!confirm('确定删除你自己保存的 API Key？删掉后回到纯规则辨证。')) return
    try {
      const r = await api.llmClear()
      cfg = r.config
      toast('已删除', 'ok')
      render()
    } catch (e) { toast(e.message, 'err') }
  }
}

render()
// 外观面板在下面定义（函数声明会提升，但 bgAssets 这类 let 变量有暂时性死区，
// 所以必须等下面那段代码走完再画，别在这里调 renderAppearance()）

// ============================================================
// 外观：水墨皮肤 + 背景图（内置 / 用户文件夹 / 本机上传）+ 框底透明度
//   · 「框」（卡片、弹层、按钮）的规矩全在 app.css 里，这里只改纸色和背景
//   · 背景图三处来源：
//       1. platform/public/assets/ink/default/  内置水墨（进仓库）
//       2. platform/data/ink/                   自己的图（不进仓库，随便放大图）
//       3. 本机上传                              存浏览器，不落盘
// ============================================================
let bgAssets = { defaults: DEFAULT_BACKGROUNDS, user: [] }

function thumbRow(list, opts) {
  if (!list.length) return ''
  return list.map(it => {
    const active = currentWallpaper() === it.url
    return `<button class="tag ${active ? 'active' : ''}" data-bg="${esc(it.url)}" title="${esc(it.url)}">
      <span class="bg-thumb" style="background-image:url('${esc(it.url)}')"></span>${esc(it.label)}
    </button>`
  }).join('')
}

function renderAppearance() {
  const doc = document.getElementById('appearance-slot')
  if (!doc) return
  const curId = currentSkinId()
  const curBtn = currentBtnStyle()
  const wp = currentWallpaper()
  const op = Math.round(currentWallpaperOpacity() * 100)
  const ca = Math.round(currentCardAlpha() * 100)
  const isUploaded = wp.startsWith('data:')

  doc.innerHTML = `
    <div class="card">
      <div class="spread" style="margin-bottom:10px">
        <div>
          <h3>外观</h3>
          <div class="tiny dim">只换纸色和背景图；卡片、弹层、按钮是同一套「框」，换背景不会变形</div>
        </div>
        <button class="btn btn-sm" id="btn-appearance-reset">恢复默认</button>
      </div>

      <div class="field">
        <label class="label">皮肤</label>
        <div class="row" style="gap:8px;flex-wrap:wrap" id="skin-picker">
          ${SKINS.map(s => `
            <button class="btn btn-sm ${s.id === curId ? 'btn-primary' : ''}" data-skin="${s.id}" title="${esc(s.desc)}">
              ${esc(s.label)}
            </button>`).join('')}
        </div>
      </div>

      <div class="field" style="margin-top:14px">
        <label class="label">按钮</label>
        <div class="row" style="gap:8px;flex-wrap:wrap" id="btn-style-picker">
          ${BUTTON_STYLES.map(s => `
            <button class="btn btn-sm ${s.id === curBtn ? 'btn-primary' : ''}" data-btn-style="${s.id}" title="${esc(s.desc)}">
              ${esc(s.label)}
            </button>`).join('')}
        </div>
        <div class="hint" style="margin-top:4px">${esc((BUTTON_STYLES.find(s => s.id === curBtn) || BUTTON_STYLES[0]).desc)}</div>
      </div>

      <div class="field" style="margin-top:14px">
        <label class="label">背景图</label>
        <div class="tiny dim" style="margin-bottom:6px">内置水墨（跟着仓库走）</div>
        <div class="row-wrap" id="bg-builtin">
          <button class="tag ${wp ? '' : 'active'}" data-bg="">不用背景</button>
          ${thumbRow(bgAssets.defaults)}
        </div>
        <div class="tiny dim" style="margin:10px 0 6px">
          我自己的图（把图片放进 <span class="mono">platform/data/ink/</span>，刷新即可选；这个文件夹不进 git）
        </div>
        <div class="row-wrap" id="bg-user">
          ${bgAssets.user.length ? thumbRow(bgAssets.user) : '<span class="tiny dim">还没有。放进去任意 png / jpg / webp / svg 都行，大小不限</span>'}
        </div>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px">
          <input type="file" id="wp-file" accept="image/*" style="display:none">
          <button class="btn btn-sm" id="btn-wp-pick">临时上传一张（存在本机浏览器）</button>
          ${wp ? '<button class="btn btn-sm btn-danger" id="btn-wp-clear">去掉背景图</button>' : ''}
          ${isUploaded ? '<span class="badge badge-soft">当前用的是本机上传的图</span>' : ''}
        </div>
      </div>

      <div class="field" style="margin-top:14px">
        <div class="row" style="gap:10px;align-items:center">
          <span class="tiny dim" style="min-width:64px">背景强度</span>
          <input type="range" id="wp-op" min="0" max="100" value="${op}" style="flex:1;max-width:260px">
          <span class="tiny mono" id="wp-op-val">${op}%</span>
        </div>
        <div class="row" style="gap:10px;align-items:center;margin-top:8px">
          <span class="tiny dim" style="min-width:64px">框底白度</span>
          <input type="range" id="card-alpha" min="0" max="100" value="${ca}" style="flex:1;max-width:260px">
          <span class="tiny mono" id="card-alpha-val">${ca}%</span>
        </div>
        <div class="hint" style="margin-top:6px">背景强度 0% 等于不看背景图；框底白度越低，背景图越能从卡片里透出来（0% 全透，文字可能不好读）。设置只存本机浏览器。</div>
      </div>
    </div>`
}

// 先画一次（内置列表兜底），接口拿到「用户文件夹」的图后再画一次
try { renderAppearance() } catch (e) { console.error('[外观] 面板渲染失败', e) }

const appSlot = document.getElementById('appearance-slot')
appSlot.addEventListener('click', e => {
  // 注意：必须限定在 #skin-picker 里面找。
  // applySkin() 会在 <html> 上写 data-skin="ink" 做皮肤标记，
  // 一旦这里写成 closest('[data-skin]')，面板里任何一次点击都会先被 <html> 接走，
  // 结果就是「点背景图 → 变成切换皮肤」，背景图永远换不掉。
  const skinBtn = e.target.closest('#skin-picker [data-skin]')
  if (skinBtn) {
    applySkin(skinBtn.dataset.skin)
    renderAppearance()
    toast('已切换皮肤：' + skinBtn.textContent.trim(), 'ok')
    return
  }
  const bgBtn = e.target.closest('[data-bg]')
  if (bgBtn) {
    applyWallpaper(bgBtn.dataset.bg || '')
    renderAppearance()
    toast(bgBtn.dataset.bg ? '背景图已换上' : '背景图已去掉', 'ok')
    return
  }
  // 按钮皮肤：同样限定作用域，别被 <html> 抢走
  const btnStyleBtn = e.target.closest('#btn-style-picker [data-btn-style]')
  if (btnStyleBtn) {
    applyBtnStyle(btnStyleBtn.dataset.btnStyle)
    renderAppearance()
    toast('按钮换成：' + btnStyleBtn.textContent.trim(), 'ok')
    return
  }
  if (e.target.id === 'btn-appearance-reset') {
    resetAppearance()
    renderAppearance()
    toast('已恢复默认外观', 'ok')
    return
  }
  if (e.target.id === 'btn-wp-pick') {
    const f = document.getElementById('wp-file')
    if (f) f.click()
    return
  }
  if (e.target.id === 'btn-wp-clear') {
    applyWallpaper('')
    renderAppearance()
    toast('背景图已去掉', 'ok')
  }
})

appSlot.addEventListener('change', async e => {
  if (e.target.id === 'wp-file') {
    const f = e.target.files && e.target.files[0]
    if (!f) return
    try {
      const url = await fileToWallpaper(f)
      applyWallpaper(url)
      renderAppearance()
      toast('背景图已换上（只在本机生效）', 'ok')
    } catch (err) { toast(err.message || '换背景图失败', 'err') }
  }
})

appSlot.addEventListener('input', e => {
  if (e.target.id === 'wp-op') {
    const v = Number(e.target.value)
    applyWallpaperOpacity(v / 100)
    const lab = document.getElementById('wp-op-val')
    if (lab) lab.textContent = v + '%'
    return
  }
  if (e.target.id === 'card-alpha') {
    const v = Number(e.target.value)
    applyCardAlpha(v / 100)
    const lab = document.getElementById('card-alpha-val')
    if (lab) lab.textContent = v + '%'
  }
})

// 背景图清单（内置 + 用户文件夹）是异步拿的，拿到后再画一次；拿不到就用兜底列表
listBackgrounds().then(a => {
  bgAssets = a
  renderAppearance()
}).catch(() => {})

$('#aside').innerHTML = `
  <div class="card">
    <h3 style="margin-bottom:10px">怎么拿 Key</h3>
    <div class="small muted" style="line-height:1.9">
      1. 打开 <span class="mono">platform.deepseek.com</span> 注册<br>
      2. 左侧「API keys」→ 新建<br>
      3. 复制 <span class="mono">sk-</span> 开头的那串，粘到左边<br>
      4. 点「测试连接」确认通，再「保存」
    </div>
  </div>
  <div class="card">
    <h3 style="margin-bottom:10px">安全说明</h3>
    <div class="small muted" style="line-height:1.9">
      · 库里存的是 AES-256-GCM 密文，主密钥在 <span class="mono">platform/data/master.key</span>（本机、不入库）<br>
      · 所有接口只返回掩码，管理员也看不到你的明文<br>
      · 这是本地 demo：HTTP 明文传输，正式上线要加 HTTPS
    </div>
  </div>`
