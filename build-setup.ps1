$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
node ./account-adapters.cjs
if($LASTEXITCODE){throw 'adapter generation'}
& ./build-session.ps1
Copy-Item ./vencord-src/LICENSE ./package/LICENSE-Vencord.txt -Force
Copy-Item ./LICENSE-VencordInstaller.txt ./package/LICENSE-VencordInstaller.txt -Force
Copy-Item ./PRIVACY.md ./package/PRIVACY.md -Force
$dist=Get-ChildItem ./vencord-src/dist -File | Where-Object {$_.Name -match '^(patcher|renderer|preload)\.(js|css)(\.LEGAL\.txt)?$'}
Compress-Archive -LiteralPath $dist.FullName -DestinationPath package/Vencord.zip -Force
Compress-Archive -Path ./vencord-src/src/userplugins/musicControls.desktop,MusicSession.cs,Bridge.cs,Setup.cs,Maintenance.cs,DiscordRestart.cs,SoundCloudControls.plugin.js,SetupDependencies.cs,AccountPlayer.cs,AccountRoutes.cs,AccountLyrics.cs,AiLyrics.cs,ProcessAudioCapture.cs,InstallView.cs,LoginFrame.cs,Brand.cs,Musicord.ico,Musicord-logo.png,main.js,library.js -DestinationPath package/Sources.zip -Force
$payload = @('package/*.dll','package/LICENSE.txt','package/NOTICE.txt','package/PRIVACY.md','package/0BDFDB.plugin.js','package/LICENSE-*.txt','package/Musicord.exe','package/SoundCloudControls.plugin.js','package/Sources.zip','package/Vencord.zip')
if($env:MUSICORD_BUNDLE_INSTALLER -eq '1'){$payload += './VencordInstallerCli.exe'}
Compress-Archive -Path $payload -DestinationPath payload.zip -Force
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /target:winexe /win32icon:Musicord.ico /resource:Musicord-logo.png,Musicord.logo /platform:x64 /optimize+ /codepage:65001 /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:Microsoft.CSharp.dll /resource:payload.zip,Package /out:../../outputs/Musicord-Setup.exe Setup.cs Maintenance.cs DiscordRestart.cs InstallView.cs SetupDependencies.cs Brand.cs
if ($LASTEXITCODE){throw 'compile failure'}
$env:TEMP=(Get-Location).Path
$env:TMP=$env:TEMP
$p=Start-Process -FilePath ..\..\outputs\Musicord-Setup.exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru -RedirectStandardError setup-error.txt
Get-Content setup-error.txt
if($p.ExitCode){throw "Setup test exit $($p.ExitCode)"}
'Setup test passed'
Get-Item ../../outputs/Musicord-Setup.exe | Select-Object Name,Length




