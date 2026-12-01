# Publica los cambios del proyecto: commit + push a GitHub. Railway despliega automáticamente desde "main".
# El mensaje del commit se toma de scripts\.mensaje-commit.txt (si no existe, usa uno genérico).
$ErrorActionPreference = "Continue"
Set-Location (Split-Path -Parent $PSScriptRoot)
$log = Join-Path (Get-Location) "publicar.log"
& {
  "=== $(Get-Date -Format s) ==="
  Remove-Item -Force lake-update.tgz -ErrorAction SilentlyContinue
  $msgFile = Join-Path $PSScriptRoot ".mensaje-commit.txt"
  $msg = if (Test-Path $msgFile) { Get-Content $msgFile -Raw } else { "Actualizacion Lake Motors" }
  $paths = Join-Path $PSScriptRoot ".borrar.txt"
  if (Test-Path $paths) { Get-Content $paths | Where-Object { $_.Trim() } | ForEach-Object { git rm -q -r --ignore-unmatch -- $_.Trim(); Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $_.Trim() }; Remove-Item -Force $paths }
  git add -A
  $tmp = New-TemporaryFile; Set-Content -Path $tmp -Value $msg -Encoding UTF8
  git commit -q -F $tmp; Remove-Item $tmp
  if (Test-Path $msgFile) { Remove-Item -Force $msgFile }
  git push origin main 2>&1
  git log --oneline -1
  git status -sb | Select-Object -First 1
  "FIN"
} *>&1 | Tee-Object -FilePath $log
Start-Sleep -Seconds 5
