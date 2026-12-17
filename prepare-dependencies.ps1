$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The pinned upstream CLI is only for development and local self-tests.
$installerUri = 'https://github.com/Vencord/Installer/releases/download/v1.5.3/VencordInstallerCli.exe'
$installerHash = '5f980c10aaee7983843dbdc540c2d2a45bb6a266f9683635ce538bc9a9190643'
if (!(Test-Path -LiteralPath 'VencordInstallerCli.exe')) {
    Invoke-WebRequest -Uri $installerUri -OutFile 'VencordInstallerCli.exe'
}
if ((Get-FileHash -LiteralPath 'VencordInstallerCli.exe').Hash -ne $installerHash) {
    throw 'Vencord Installer hash mismatch.'
}

$sdkVersion = '1.0.4370.26'
$sdkUri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
if (!(Test-Path -LiteralPath 'webview/Microsoft.Web.WebView2.nuspec')) {
    Invoke-WebRequest -Uri $sdkUri -OutFile 'webview-sdk.zip'
    Expand-Archive -LiteralPath 'webview-sdk.zip' -DestinationPath 'webview'
}
foreach ($dll in @(
    'webview/lib/net462/Microsoft.Web.WebView2.Core.dll',
    'webview/lib/net462/Microsoft.Web.WebView2.WinForms.dll',
    'webview/runtimes/win-x64/native/WebView2Loader.dll'
)) {
    $signature = Get-AuthenticodeSignature -LiteralPath $dll
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation') {
        throw "WebView2 signature verification failed: $dll"
    }
}
