param([string]$GradleCommand = '')
$ErrorActionPreference = 'Stop'
$taskRepo = Split-Path -Parent $PSScriptRoot
$taskAndroid = Join-Path $taskRepo 'apps/security-admin'
if (-not (Test-Path -LiteralPath (Join-Path $taskAndroid 'signing.properties'))) {
    throw 'Falta apps/security-admin/signing.properties. Usa la clave de firma original; no generes otra para actualizar una instalación existente.'
}
if (-not $GradleCommand) { $GradleCommand = Join-Path $taskAndroid 'gradlew.bat' }
Push-Location -LiteralPath $taskRepo
try { node scripts/build-security-web.mjs; if ($LASTEXITCODE -ne 0) { throw 'No se pudo empaquetar el panel.' } } finally { Pop-Location }
& $GradleCommand -p $taskAndroid assembleRelease lintRelease --console=plain
if ($LASTEXITCODE -ne 0) { throw 'La compilación o la revisión de Android falló. No publicar.' }
$taskVersion = Get-Content -LiteralPath (Join-Path $taskAndroid 'version.json') -Raw | ConvertFrom-Json
$taskOutput = Join-Path $taskRepo 'artifacts/security-admin'
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
$taskApk = Join-Path $taskOutput "Asiste-Seguridad-$($taskVersion.version_name).apk"
Copy-Item -LiteralPath (Join-Path $taskAndroid 'app/build/outputs/apk/release/app-release.apk') -Destination $taskApk
Write-Output "APK firmado: $taskApk"
