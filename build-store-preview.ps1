$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

node port-vc.cjs
if ($LASTEXITCODE) { throw 'Renderer generation failed.' }
Push-Location vencord-src
try {
    $env:VENCORD_HASH = 'a272554'
    $env:VENCORD_REMOTE = 'Vendicated/Vencord'
    pnpm install --frozen-lockfile
    if ($LASTEXITCODE) { throw 'Vencord dependency installation failed.' }
    pnpm build --dev --disable-updater
    if ($LASTEXITCODE) { throw 'Vencord build failed.' }
    pnpm test:ts
    if ($LASTEXITCODE) { throw 'Vencord type checking failed.' }
}
finally {
    Pop-Location
}

# Reuse the existing setup build, changing only the target and Store entry point.
New-Item -ItemType Directory -Path 'artifacts' -Force | Out-Null
$script = Get-Content -LiteralPath build-setup.ps1 -Raw
$script = $script.Replace('Set-Location $PSScriptRoot', 'Set-Location "' + $PSScriptRoot + '"')
$script = $script.Replace('/target:winexe /win32icon:Musicord.ico', '/target:winexe /define:STORE_RELEASE /win32icon:Musicord.ico')
$script = $script.Replace('../../outputs/Musicord-Setup.exe', './artifacts/Musicord-Store-Preview.exe')
$script = $script.Replace('..\..\outputs\Musicord-Setup.exe', '.\artifacts\Musicord-Store-Preview.exe')
$previousBundle = $env:MUSICORD_BUNDLE_INSTALLER
try {
    $env:MUSICORD_BUNDLE_INSTALLER = '1'
    & ([ScriptBlock]::Create($script))
} finally {
    $env:MUSICORD_BUNDLE_INSTALLER = $previousBundle
}
