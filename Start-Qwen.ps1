$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$modelDir = 'data/models/Qwen2.5-1.5B-Instruct-GGUF'
$modelName = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
$runtime = 'data/models/llama-runtime'
$archiveName = 'llama-b12919-bin-win-vulkan-x64.zip'
New-Item -ItemType Directory -Path $modelDir,$runtime -Force | Out-Null
function Get-VerifiedFile($Uri, $Path, $Expected) {
  if (-not (Test-Path -LiteralPath $Path)) {
    curl.exe -fSL --retry 3 --connect-timeout 15 -o $Path $Uri
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $Path. Retry using a freshly downloaded verified file." }
  }
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant() -ne $Expected) {
    throw "Checksum mismatch for $Path."
  }
}
$model = Join-Path $modelDir $modelName
$archive = Join-Path $runtime $archiveName
Get-VerifiedFile ('https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/' + $modelName) $model '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
Get-VerifiedFile ('https://github.com/ggml-org/llama.cpp/releases/download/b12919/' + $archiveName) $archive '1089e2e53fdfd988fc3c1705d40980aab0b86b936a646506efab13463dee887c'
$server = Join-Path $runtime 'llama-server.exe'
if (-not (Test-Path -LiteralPath $server)) { Expand-Archive -LiteralPath $archive -DestinationPath $runtime -Force }
$keyFile = Join-Path $runtime 'bozorai-loopback.key'
if (-not (Test-Path -LiteralPath $keyFile)) {
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $bytes = New-Object byte[] 32; $generator.GetBytes($bytes) } finally { $generator.Dispose() }
  Set-Content -LiteralPath $keyFile -Value ([Convert]::ToBase64String($bytes)) -Encoding ASCII
}
& $server --model $model --alias 'Qwen2.5-1.5B-Instruct-Q4_K_M' --host 127.0.0.1 --port 11436 --n-gpu-layers 99 --ctx-size 4096 --parallel 1 --no-ui --api-key-file $keyFile
exit $LASTEXITCODE
