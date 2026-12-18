$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot

$null=New-Item -Force -ItemType Directory -Path package
Copy-Item webview/lib/net462/Microsoft.Web.WebView2.Core.dll,webview/lib/net462/Microsoft.Web.WebView2.WinForms.dll,webview/runtimes/win-x64/native/WebView2Loader.dll,webview/LICENSE.txt,webview/NOTICE.txt -Destination package -Force
Copy-Item SoundCloudControls.plugin.js,0BDFDB.plugin.js,LICENSE-BetterDiscordAddons.txt -Destination package -Force
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /codepage:65001 /target:winexe /win32icon:Musicord.ico /resource:Musicord-logo.png,Musicord.logo /platform:x64 /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:package/Microsoft.Web.WebView2.Core.dll /r:package/Microsoft.Web.WebView2.WinForms.dll /resource:main.js,main.js /resource:library.js,library.js /r:System.Web.Extensions.dll /out:package/Musicord.exe MusicSession.cs Bridge.cs AccountPlayer.cs AccountRoutes.cs LoginFrame.cs Brand.cs AccountLyrics.cs AiLyrics.cs ProcessAudioCapture.cs
if($LASTEXITCODE){throw "compile"}
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /codepage:65001 /target:winexe /win32icon:Musicord.ico /resource:Musicord-logo.png,Musicord.logo /platform:x64 /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:package/Microsoft.Web.WebView2.Core.dll /r:package/Microsoft.Web.WebView2.WinForms.dll /resource:main.js,main.js /resource:library.js,library.js /r:System.Web.Extensions.dll /define:TEST /out:package/MusicordTest.exe MusicSession.cs Bridge.cs AccountPlayer.cs AccountRoutes.cs LoginFrame.cs Brand.cs AccountLyrics.cs AiLyrics.cs ProcessAudioCapture.cs
if($LASTEXITCODE){throw 'compile failed'}
$p=Start-Process -FilePath .\package\Musicord.exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru -RedirectStandardError session-error.txt
Get-Content session-error.txt
if($p.ExitCode){throw "Session test $($p.ExitCode)"}
'Musicord runtime OK'

