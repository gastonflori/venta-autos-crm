# Publica Lake Motors v2: quita archivos de la version anterior, commitea y sube a GitHub (Railway despliega solo).
Set-Location "$env:USERPROFILE\venta-autos-crm"
Remove-Item -Force lake-motors-v2.tgz -ErrorAction SilentlyContinue
git rm -q --cached -r --ignore-unmatch app.js index.html styles.css logo.png PROJECT_CONTEXT.md DEPLOY.md vendor
Remove-Item -Force -Recurse app.js, index.html, styles.css, logo.png, PROJECT_CONTEXT.md, DEPLOY.md, vendor -ErrorAction SilentlyContinue
git add -A
git commit -q -m "Lake Motors v2: modelo relacional, permisos por rol, sitio publico, portal de clientes, caja y cuotas" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" -m "Claude-Session: https://claude.ai/code/session_01CLUXLf6HHLaHdNVrq1Zq8r"
git push origin main
git log --oneline -1
Write-Host "LISTO - Railway va a desplegar automaticamente." -ForegroundColor Green
