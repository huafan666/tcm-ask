# 打包.ps1 — 打一个「双击就能用、目标电脑不需要装 Node」的绿色版
# ============================================================
# 产物：
#   dist\启动辨证平台.bat      ← 双击即用（自带 node.exe）
#   dist\使用说明.txt
#   dist\辨证平台-便携版.zip   ← 可以直接发给别人
#   dist\app\**                ← 程序本体（node.exe + 代码 + 条文库）
#
# 做法：把「平台」（platform/）连同它真正需要的 core/engine/llm/dev/plugins/data
# 一起收进来，再塞一份便携 node.exe；首次运行时自动建库、建演示账号。
# 注意：不打包任何 .env / 密钥 —— 每个人的 AI Key 在网页「设置」里自己填。
# ============================================================
$ErrorActionPreference = 'Stop'
$SRC = Split-Path -Parent $MyInvocation.MyCommand.Path
$OUT = Join-Path $SRC 'dist'
$APP = Join-Path $OUT 'app'

Write-Host ''
Write-Host '=== 打包 辨证平台 · 便携版 ===' -ForegroundColor Green
Write-Host ('源目录: ' + $SRC)

# ---------- 1. 找 node.exe ----------
$nodeExe = $null
$cand = @()
try { $cmd = Get-Command node -ErrorAction Stop; if ($cmd -and $cmd.Source) { $cand += $cmd.Source } } catch {}
$cand += 'D:\nodejs\node.exe'
$cand += 'C:\Program Files\nodejs\node.exe'
$cand += (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
foreach ($c in $cand) { if ($c -and (Test-Path $c)) { $nodeExe = $c; break } }
if (-not $nodeExe) {
  Write-Host '找不到 node.exe —— 请先把 Node 装在本机（打包用），或手动把 node.exe 放到 dist\app\node.exe' -ForegroundColor Red
  exit 1
}
$nodeVer = (& $nodeExe -v).Trim()
Write-Host ('  node: ' + $nodeExe + '  (' + $nodeVer + ', ' + [math]::Round((Get-Item $nodeExe).Length / 1MB, 1) + ' MB)')

# 平台要用 node:sqlite（Node 22.5+ 才有），太低就别打了
$major = [int]($nodeVer.TrimStart('v').Split('.')[0])
if ($major -lt 22) {
  Write-Host ('  Node 版本太低（' + $nodeVer + '），平台需要 22 以上（node:sqlite）') -ForegroundColor Red
  exit 1
}

# ---------- 2. 清空输出 ----------
if (Test-Path $OUT) { Remove-Item $OUT -Recurse -Force }
New-Item -ItemType Directory -Force -Path $APP | Out-Null

# ---------- 3. 拷贝程序本体 ----------
# 只收运行时真的用得上的：platform 全量 + core/engine/llm + dev（画布要用）+ plugins + 精简 data
$copyDirs = @('platform', 'core', 'engine', 'llm', 'plugins', 'dev', 'web')
foreach ($d in $copyDirs) {
  $from = Join-Path $SRC $d
  if (-not (Test-Path $from)) { Write-Warning ('  缺少目录: ' + $d); continue }
  Copy-Item $from (Join-Path $APP $d) -Recurse -Force
  Write-Host ('  拷贝 ' + $d + '/')
}

# data：只要运行时要读的（条文相关 js + 对照表），不带上万字的原始典籍和审核稿
New-Item -ItemType Directory -Force -Path (Join-Path $APP 'data') | Out-Null
Copy-Item (Join-Path $SRC 'data\*') (Join-Path $APP 'data') -Recurse -Force
foreach ($junk in @('data\texts', 'data\review', 'data\yian')) {
  $p = Join-Path $APP $junk
  if (Test-Path $p) { Remove-Item $p -Recurse -Force; Write-Host ('  排除 ' + $junk) }
}

# 运行产生的本地状态一律不带
$junk2 = @(
  'platform\data',
  'plugins\.layout.json',
  'dev\.backups',
  '.env',
  '平台数据.db'
)
foreach ($j in $junk2) {
  $p = Join-Path $APP $j
  if (Test-Path $p) { Remove-Item $p -Recurse -Force; Write-Host ('  排除 ' + $j) }
}
# 保险：任何 .env 都不进包（防止把真实 Key 打给别人）
Get-ChildItem $APP -Recurse -Force -Filter '.env*' -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -ne 'env.example' } |
  ForEach-Object { Remove-Item $_.FullName -Force; Write-Host ('  排除密钥文件 ' + $_.Name) }

# ---------- 4. 便携 node.exe ----------
Copy-Item $nodeExe (Join-Path $APP 'node.exe') -Force
Write-Host '  拷贝 node.exe（目标电脑不需要装 Node）'

# ---------- 5. 一键启动脚本（GBK 写，中文才不乱码） ----------
$bat = @'
@echo off
chcp 65001 >nul
title 辨证平台 · 关掉这个窗口就是停止
cd /d "%~dp0app"

if not exist "node.exe" (
  echo.
  echo [错误] 缺少 node.exe —— 压缩包可能没解压完整，请重新解压。
  echo.
  pause
  exit /b 1
)
if not exist "platform\server.js" (
  echo.
  echo [错误] 缺少 platform\server.js —— 请在解压后的文件夹里运行本脚本。
  echo.
  pause
  exit /b 1
)

rem 首次运行：建库 + 建演示账号（admin/doctor/patient）
if not exist "platform\data\platform.db" (
  echo.
  echo   首次运行：正在初始化数据库和演示账号，请稍等 ...
  node.exe platform\seed.js
  echo.
)

rem 3 秒后自动开浏览器（服务还在启动中，所以放在后台等一会）
start "" /min cmd /c "ping -n 4 127.0.0.1 >nul & start "" http://127.0.0.1:3095/"

echo ============================================================
echo   辨证平台 正在启动 ...
echo   浏览器会自动打开 http://127.0.0.1:3095
echo   演示账号：admin / admin123  ·  doctor / doctor123  ·  patient / patient123
echo   （第一次登录后请到「设置」改密码、填自己的 AI Key）
echo ------------------------------------------------------------
echo   要停止服务：直接关掉这个窗口
echo ============================================================
echo.

node.exe platform\server.js

echo.
echo 服务已停止（或启动失败，请看上面的提示）。
pause
'@
$batPath = Join-Path $OUT '启动辨证平台.bat'
$gbk = [System.Text.Encoding]::GetEncoding(936)
[System.IO.File]::WriteAllText($batPath, ($bat -replace "`r?`n", "`r`n"), $gbk)

# ---------- 6. 使用说明 ----------
$readme = @'
辨证平台 · 便携版（免安装）
============================

【怎么用】
  1. 把压缩包解压到任意目录（路径里有中文、有空格都没关系）
  2. 双击「启动辨证平台.bat」
  3. 黑色窗口出现后，浏览器会自动打开 http://127.0.0.1:3095
  4. 要停止：直接关掉那个黑色窗口

  目标电脑不需要安装 Node —— node.exe 已经打包在里面了。

【演示账号】
  admin   / admin123    管理员（审核台、条文工作台、画布）
  doctor  / doctor123   医生（已认证）
  patient / patient123  患者

  第一次登录后请到「设置」改密码，并填上自己的 AI Key。

【AI 解释（可选）】
  不填 Key 也能用：结论、依据、追问全都照常，只是没有那段 AI 病情解释。
  想开：
    1. 登录 → 右上角「设置」
    2. 填 DeepSeek 的 API Key（https://platform.deepseek.com）
    3. 点「测试连接」→ 通了再「保存」
  Key 只存在你这台电脑的本地数据库里，不会上传。

【数据存在哪】
  解压目录\app\platform\data\platform.db     （账号、草稿、社区、问诊记录都在这一个文件）
  备份就直接复制这个文件；换电脑把它带走即可。
  删掉它再启动 = 全新初始化（演示账号会重建，自己的数据清空）。

【常见问题】
  · 双击后窗口一闪就没了
      → 多半是路径里有特殊字符或杀软拦截，试着解压到 D:\辨证平台 这种短路径再试
  · 提示端口被占用
      → 已经有另一个窗口在跑了，先关掉旧的（或重启电脑）
  · 浏览器没自动打开
      → 手动在地址栏输入 http://127.0.0.1:3095
  · 卡片/面板看不清
      → 画布页右上角「外观」可以调面板透明度；平台页在「设置 → 外观」
  · 杀毒软件报警
      → 便携版 node.exe 常被误报，加个信任即可（程序只在本机跑，不联网上传）

【说明】
  · 纯本地运行，只有「AI 解释」那一项会连网（连的是你自己填的 Key 对应的服务）
  · 仅供学习参考，不能替代执业医师的诊断
'@
Set-Content -Path (Join-Path $OUT '使用说明.txt') -Value $readme -Encoding UTF8

# ---------- 7. 自检：真的能起来吗 ----------
Write-Host ''
Write-Host '=== 自检：用打包产物起一次服务 ===' -ForegroundColor Cyan
$testData = Join-Path $OUT '_selftest_data'
$proc = $null
try {
  $env:PLATFORM_PORT = '3188'
  $env:PLATFORM_DATA_DIR = $testData
  # 先建库
  $seed = Start-Process -FilePath (Join-Path $APP 'node.exe') -ArgumentList 'platform/seed.js' -WorkingDirectory $APP -PassThru -Wait -NoNewWindow
  $proc = Start-Process -FilePath (Join-Path $APP 'node.exe') -ArgumentList 'platform/server.js' -WorkingDirectory $APP -PassThru -NoNewWindow
  Start-Sleep -Seconds 5
  $ok = $false
  $page = ''
  for ($i = 0; $i -lt 12; $i++) {
    try {
      $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:3188/' -UseBasicParsing -TimeoutSec 3
      if ($resp.StatusCode -eq 200) { $ok = $true; $page = $resp.Content; break }
    } catch { Start-Sleep -Milliseconds 800 }
  }
  if (-not $ok) { throw '打不开首页' }
  $checks = [ordered]@{
    '首页 200'          = $ok
    '页面含前端资源'    = (($page -match '/p/css/app\.css') -and ($page -match '/p/js/'))
    '外观接口'          = ((Invoke-WebRequest -Uri 'http://127.0.0.1:3188/api/appearance/assets' -UseBasicParsing -TimeoutSec 5).Content -match '"ok":true')
    '条文库数量'        = ((Invoke-WebRequest -Uri 'http://127.0.0.1:3188/api/home' -UseBasicParsing -TimeoutSec 5).Content -match '"total"')
  }
  foreach ($k in $checks.Keys) {
    Write-Host ('  ' + $(if ($checks[$k]) { '✓' } else { '✗' }) + ' ' + $k) -ForegroundColor $(if ($checks[$k]) { 'Green' } else { 'Red' })
  }
  if ($checks.Values -contains $false) { Write-Host '  自检有失败项，包可能不完整' -ForegroundColor Red }
  else { Write-Host '  自检通过 ✓ —— 这个包在没装 Node 的电脑上双击就能跑' -ForegroundColor Green }
} catch {
  Write-Host ('  自检失败: ' + $_.Exception.Message) -ForegroundColor Red
} finally {
  if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item Env:\PLATFORM_PORT -ErrorAction SilentlyContinue
  Remove-Item Env:\PLATFORM_DATA_DIR -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 400
  if (Test-Path $testData) { Remove-Item $testData -Recurse -Force -ErrorAction SilentlyContinue }
  # 自检时服务会顺手建 platform\data\ink —— 恢复干净，别把它带进 zip
  $appData = Join-Path $APP 'platform\data'
  if (Test-Path $appData) { Remove-Item $appData -Recurse -Force -ErrorAction SilentlyContinue }
}

# ---------- 8. 打 zip ----------
$zip = Join-Path $OUT '辨证平台-便携版.zip'
try {
  Compress-Archive -Path (Join-Path $OUT 'app'), (Join-Path $OUT '启动辨证平台.bat'), (Join-Path $OUT '使用说明.txt') -DestinationPath $zip -CompressionLevel Optimal -Force
  Write-Host ('  已生成 zip: ' + $zip + '  (' + [math]::Round((Get-Item $zip).Length / 1MB, 1) + ' MB)')
} catch {
  Write-Host ('  打 zip 失败（不影响 dist 目录直接拷走）: ' + $_.Exception.Message) -ForegroundColor Yellow
}

$totalMB = [math]::Round(((Get-ChildItem $OUT -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
Write-Host ''
Write-Host ('完成：' + $OUT + '  （共 ' + $totalMB + ' MB）') -ForegroundColor Green
Write-Host ('给别人发：' + $zip) -ForegroundColor Cyan
Write-Host ''
