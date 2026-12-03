param(
  [int]$Port = 4174,
  [switch]$Demo,
  [switch]$Offline,
  [switch]$WithQwen,
  [string]$CatalogExport
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw 'Install Node.js 22.13 or newer before launching BozorAI.'
}
node -e "const [major, minor] = process.versions.node.split('.').map(Number); if (major < 22 || major === 22 && minor < 13) process.exit(1)"
if ($LASTEXITCODE -ne 0) { throw 'BozorAI requires Node.js 22.13 or newer.' }
if (-not (Test-Path -LiteralPath 'node_modules/esbuild/package.json')) {
  npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$env:PORT = [string]$Port
if ($Demo) { $env:BOZORAI_MODE = 'demo' }
if ($Offline) { $env:BOZORAI_OFFLINE = '1' }
if ($CatalogExport) { $env:BOZORAI_SHOP_CATALOG_EXPORT = (Resolve-Path -LiteralPath $CatalogExport).Path }
$qwenChild = $null
try {
  $modelId = 'Qwen2.5-1.5B-Instruct-Q4_K_M'
  $qwenOrigin = 'http://127.0.0.1:11436'
  $keyFile = 'data/models/llama-runtime/bozorai-loopback.key'
  $qwenServer = 'data/models/llama-runtime/llama-server.exe'
  $file = 'data/models/Qwen2.5-1.5B-Instruct-GGUF/qwen2.5-1.5b-instruct-q4_k_m.gguf'
  $expected = '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
  $qwenInstalled = (Test-Path -LiteralPath $file) -and (Test-Path -LiteralPath $qwenServer) -and (Test-Path -LiteralPath $keyFile)
  if ($WithQwen -or ($qwenInstalled -and -not $Demo -and -not $env:BOZORAI_LLAMA_URL -and -not $env:BOZORAI_OLLAMA_URL)) {
    try {
      if (-not $qwenInstalled -or (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant() -ne $expected) {
        throw 'The verified local Qwen files are missing. Use Start-Qwen.ps1 to set them up.'
      }
      if (-not (Get-NetTCPConnection -LocalPort 11436 -State Listen -ErrorAction SilentlyContinue)) {
        $arguments = @('--model', $file, '--alias', $modelId, '--host', '127.0.0.1', '--port', '11436',
          '--n-gpu-layers', '99', '--ctx-size', '4096', '--parallel', '1', '--no-ui', '--api-key-file', $keyFile)
        $qwenProcess = @{ FilePath = (Resolve-Path -LiteralPath $qwenServer).Path; ArgumentList = $arguments
          WorkingDirectory = $PSScriptRoot; WindowStyle = 'Hidden'; PassThru = $true }
        $qwenChild = Start-Process @qwenProcess
      }
      $qwenKey = (Get-Content -LiteralPath $keyFile -Raw).Trim()
      $headers = @{ Authorization = 'Bearer ' + $qwenKey }
      $qwenReady = $false
      for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if ($qwenChild -and $qwenChild.HasExited) { break }
        try {
          $models = Invoke-RestMethod -Uri "$qwenOrigin/v1/models" -Headers $headers -TimeoutSec 2
          if ($modelId -in $models.data.id) { $qwenReady = $true; break }
        } catch {}
        Start-Sleep -Milliseconds 500
      }
      if (-not $qwenReady) { throw 'The local Qwen server did not become ready.' }
      $env:BOZORAI_LLM_API_KEY = $qwenKey
      $env:BOZORAI_LLAMA_URL = $qwenOrigin
      $env:BOZORAI_LLAMA_MODEL = $modelId
      $env:BOZORAI_LLM_SHA256 = $expected
    } catch {
      if ($WithQwen) { throw }
      Write-Warning ($_.Exception.Message + ' BozorAI will use its exact-variant rules.')
    }
  }
  npm start
  $bozorExit = $LASTEXITCODE
} finally {
  if ($qwenChild -and -not $qwenChild.HasExited) { Stop-Process -Id $qwenChild.Id -ErrorAction SilentlyContinue }
}
exit $bozorExit
