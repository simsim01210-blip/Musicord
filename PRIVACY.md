# Musicord privacy statement

Musicord is a Windows audio playback controller maintained by the Musicord project. This statement describes the Musicord 2.7.1 source and is provided for review before the first public binary release.

## What Musicord does with data

- Music accounts are connected through pages supplied by SoundCloud, Spotify or Google/YouTube Music inside Microsoft Edge WebView2. The provider's sign-in form processes the information you enter. WebView2 stores the browser session, cookies and cache on your computer under the current Windows user profile.
- To display and control playback, Musicord reads track titles, artists, playback progress, artwork, playlists, liked tracks, searches and playback controls from the selected service. Its player exchanges the necessary state and commands with the integrated Discord panel through files local to the current Windows user.
- If lyrics are enabled and provider lyrics are unavailable, Musicord can send the track title and artist name to LRCLIB to find matching lyrics. You can turn off lyrics from the player settings.
- If you enable listening activity, Musicord shares music activity metadata with Discord, including a canonical song link when available. It can continue showing the selected song and its fixed playback position while paused, and show an advertisement while one is playing. Other people may see that information according to your Discord activity-sharing settings. Listening activity is off by default in Musicord. The optional music-only setting filters other activities within the integrated client.
- The optional Musicord heart feature uses Discord OAuth account authorization (`identify`) and a Musicord server hosted on Cloudflare. On first launch after installation, the official Discord consent page opens once if the account is unconnected. You may decline consent and continue using the music player. It verifies your Discord user ID and display name, stores a hashed session credential, and temporarily stores a hash of the publicly shared song link when listening activity is enabled. The server retains the sender/recipient IDs, song hash and timestamps needed to prevent a second like for the same recipient and track and deliver the notification. Only the recipient can read their pending notifications. Discord OAuth tokens are not stored. The desktop credential is encrypted with Windows-backed Electron safeStorage. You can disconnect hearts in the Musicord menu. Disconnect revokes the current session and clears its song availability; duplicate-prevention records remain so reconnection cannot generate another like. For data removal, contact the project through the support repository without posting private details publicly.
- Artwork and music content are retrieved from the relevant service and its content delivery providers. These requests may expose normal web connection information, such as your IP address, to those services.

The Musicord player uses a local WebView2 profile and local bridge files. The Musicord playback implementation does not operate its own account or playback-history server. The bundled Vencord client integration, WebView2, Discord and music services are separate components with their own functionality and network behavior.

## Local storage and removal

Account sessions and application preferences may remain on the device between launches. You can sign out of music services through their account interfaces. Removing Musicord through Windows Installed Apps removes Musicord's local browser profile, settings, playback state and installed components, and restores the Discord files changed by its installer. Data retained independently by music providers, Discord, Microsoft or other third parties is governed by their own policies and account controls.

## Third-party policies

- [Discord](https://discord.com/privacy)
- [SoundCloud](https://soundcloud.com/pages/privacy)
- [Spotify](https://www.spotify.com/legal/privacy-policy/)
- [Google / YouTube Music](https://policies.google.com/privacy)
- [Microsoft](https://privacy.microsoft.com/privacystatement)
- [Vencord](https://github.com/Vendicated/Vencord)
- [LRCLIB](https://lrclib.net/)

For questions about Musicord or this statement, contact the project maintainers through the [Musicord support tracker](https://github.com/simsim01210-blip/Musicord/issues). The tracker is public. Do not include passwords, account tokens, cookies or any private data in an issue.

---

# Musicord 개인정보 처리 안내

Musicord는 Windows에서 음악 재생을 제어하는 프로그램입니다. 이 문서는 Musicord 2.7.1 소스의 실제 동작을 기준으로 작성한 공개 배포 전 검토용 안내입니다.

음악 계정 연결은 Microsoft Edge WebView2 안에 열린 SoundCloud, Spotify 또는 Google/YouTube Music의 로그인 페이지에서 이루어집니다. 입력한 정보는 로그인 서비스를 제공하는 플랫폼이 처리합니다. 쿠키, 로그인 세션, 캐시와 앱 설정은 현재 Windows 사용자 계정에 저장될 수 있습니다.

Musicord는 선택한 서비스에서 곡 제목, 아티스트, 앨범 표지, 재생 상태, 재생목록, 좋아요, 검색 결과와 재생 조작 정보를 읽고 Discord 내부 재생 바와 연결하기 위해 컴퓨터의 로컬 파일을 사용합니다. Musicord 재생 기능에는 별도의 계정·재생 이력 서버가 없습니다. 가사 기능을 사용할 때 서비스에서 가사를 제공하지 않으면 곡명과 아티스트가 LRCLIB에 전달될 수 있습니다. 음악 활동 표시를 켜면 곡 정보와 확인 가능한 곡 페이지 링크가 Discord로 전달됩니다. 일시 정지 중에도 곡과 멈춘 재생 위치가 표시되며 광고 재생 중에는 광고가 표시될 수 있습니다. Discord의 활동 공유 설정에 따라 다른 사람에게도 이 정보가 보일 수 있습니다. Musicord의 활동 표시 기본 설정은 꺼짐입니다. 음악만 공유 설정은 연동된 클라이언트에서 그 외 활동을 필터링합니다.

뮤직 서비스, 앨범 이미지 제공처와 접속할 때는 해당 서비스가 IP 주소 등 일반적인 네트워크 접속 정보를 처리할 수 있습니다. 포함된 Vencord, WebView2, Discord 및 음악 서비스의 독립적인 기능과 네트워크 동작에는 각 제공처의 정책이 적용됩니다.


음악 서비스의 계정 화면에서 로그아웃할 수 있습니다. Windows 설치된 앱에서 Musicord 제거를 진행하면 Musicord의 로컬 브라우저 프로필, 설정, 재생 상태와 설치 구성 요소를 정리하고 설치 시 변경했던 Discord 파일을 복원합니다. 서비스 자체가 보유한 데이터는 각 서비스의 계정 관리 기능으로 관리해야 합니다.

문의는 [Musicord 지원 저장소](https://github.com/simsim01210-blip/Musicord/issues)에서 할 수 있습니다. 공개 이슈에 비밀번호, 인증 토큰, 쿠키 등 개인정보를 올리지 마세요.

선택 기능인 Musicord 하트는 Discord 계정 인증(identify)과 Cloudflare에 호스팅된 알림 서버를 사용합니다. 설치 후 첫 실행 때 계정이 연결되지 않았다면 공식 Discord 승인 페이지를 한 번 엽니다. 승인을 거부해도 음악 재생 기능을 계속 사용할 수 있습니다. 인증된 Discord 사용자 ID와 표시 이름, 세션 인증 정보의 해시, 활동 공유가 켜진 동안 공개 곡 주소의 해시를 서버에서 처리합니다. 동일한 상대방의 동일한 곡에 중복 하트를 보내지 못하도록 보내는 사람과 받는 사람의 ID, 곡 해시, 시간 및 알림 수신 여부를 보관합니다. 알림은 받는 사람만 확인할 수 있습니다. Discord OAuth 토큰은 저장하지 않으며 데스크톱 세션은 Windows에서 제공하는 암호화 저장소로 보호합니다. Musicord 메뉴에서 하트 연결을 해제하면 현재 세션과 곡 공유를 중단합니다. 재연결 후에도 중복 전송을 방지하기 위한 기록은 유지합니다. 데이터 삭제 관련 문의는 지원 저장소를 통해 개인정보를 공개하지 않고 요청하세요.
