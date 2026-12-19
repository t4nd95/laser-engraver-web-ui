# Lazer Kazima - yerel web sunucusu (kurulum gerektirmez, Windows PowerShell ile calisir)
# Web Serial (USB) yalnizca guvenli adreste calisir; http://localhost bu sarti saglar.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path
$host.UI.RawUI.WindowTitle = 'Lazer Kazima - sunucu'

$listener = $null; $port = 0
foreach ($p in 8765..8775) {
  try {
    $l = New-Object System.Net.HttpListener
    $l.Prefixes.Add("http://localhost:$p/")
    $l.Start(); $listener = $l; $port = $p; break
  } catch { }
}
if (-not $listener) {
  Write-Host 'Sunucu baslatilamadi: 8765-8775 portlari dolu.' -ForegroundColor Red
  Read-Host 'Kapatmak icin Enter'; exit 1
}
$url = "http://localhost:$port/"

Write-Host ''
Write-Host '  Lazer Kazima Kontrol Paneli' -ForegroundColor Cyan
Write-Host "  Adres : $url"
Write-Host '  Uygulama Chrome veya Edge ile aciliyor...'
Write-Host '  Bu pencereyi KAPATMAYIN. Isiniz bitince bu pencereyi kapatmaniz yeterli.' -ForegroundColor Yellow
Write-Host ''

# Chrome varsa Chrome, yoksa Edge; uygulama penceresi olarak ac
$cands = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$browser = $cands | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
try {
  if ($browser) { Start-Process -FilePath $browser -ArgumentList "--app=$url", '--window-size=1440,900' }
  else { Write-Host '  Chrome/Edge bulunamadi; varsayilan tarayici aciliyor (USB baglantisi icin Chrome/Edge gerekir).' -ForegroundColor Yellow; Start-Process $url }
} catch { Write-Host "  Tarayici acilamadi. Elle acin: $url" -ForegroundColor Yellow }

$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'application/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'
  '.jpg' = 'image/jpeg'; '.json' = 'application/json'; '.ico' = 'image/x-icon'; '.md' = 'text/plain; charset=utf-8'
}
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
    if ($rel -eq '') { $rel = 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $full -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($full)
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $res.ContentType = $(if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' })
      $res.Headers.Add('Cache-Control', 'no-store')
    } else {
      $res.StatusCode = 404; $bytes = [Text.Encoding]::UTF8.GetBytes('Bulunamadi')
    }
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch { } finally { $res.Close() }
}
