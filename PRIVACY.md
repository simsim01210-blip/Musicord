# Musicord privacy statement

Musicord is a Windows audio playback controller maintained by the Musicord project. This statement describes the Musicord 2.7.1 source and is provided for review before the first public binary release.

## What Musicord does with data

- Music accounts are connected through pages supplied by SoundCloud, Spotify or Google/YouTube Music inside Microsoft Edge WebView2. The provider's sign-in form processes the information you enter. WebView2 stores the browser session, cookies and cache on your computer under the current Windows user profile.
- To display and control playback, Musicord reads track titles, artists, playback progress, artwork, playlists, liked tracks, searches and playback controls from the selected service. Its player exchanges the necessary state and commands with the integrated Discord panel through files local to the current Windows user.
- If lyrics are enabled and provider lyrics are unavailable, Musicord can send the track title and artist name to LRCLIB to find matching lyrics. You can turn off lyrics from the player settings.
- Optional AI lyrics mode analyzes only the selected music service's audible playback rendered by the Musicord WebView2 process tree, only while playback is active and provider and search lyrics are unavailable. It downloads a verified multilingual Whisper model and engine from GitHub and Hugging Face on first use. A public SoundCloud track description, when available, can provide a language hint and creator-provided lyric reference for recognition and the next line. Audio chunks are processed on this computer, without uploading them to an Internet service or recording the microphone. Estimated caption timing is cached in memory for the current track, allowing previously analyzed lines to appear when replaying it. Turning off AI lyrics, pausing, changing tracks or closing Musicord stops analysis. Generated captions can be inaccurate or delayed.
- If you enable listening activity, Musicord shares music activity metadata with Discord. Other people may see that information according to your Discord activity-sharing settings. Listening activity is off by default in Musicord. The optional music-only setting filters other activities within the integrated client.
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

Musicord는 선택한 서비스에서 곡 제목, 아티스트, 앨범 표지, 재생 상태, 재생목록, 좋아요, 검색 결과와 재생 조작 정보를 읽고 Discord 내부 재생 바와 연결하기 위해 컴퓨터의 로컬 파일을 사용합니다. Musicord 재생 기능에는 별도의 계정·재생 이력 서버가 없습니다. 가사 기능을 사용할 때 서비스에서 가사를 제공하지 않으면 곡명과 아티스트가 LRCLIB에 전달될 수 있습니다. 음악 활동 표시를 켜면 Discord로 곡 정보가 전달되어 Discord의 활동 공유 설정에 따라 다른 사람에게도 표시될 수 있습니다. Musicord의 활동 표시 기본 설정은 꺼짐입니다. 음악만 공유 설정은 연동된 클라이언트에서 그 외 활동을 필터링합니다.

뮤직 서비스, 앨범 이미지 제공처와 접속할 때는 해당 서비스가 IP 주소 등 일반적인 네트워크 접속 정보를 처리할 수 있습니다. 포함된 Vencord, WebView2, Discord 및 음악 서비스의 독립적인 기능과 네트워크 동작에는 각 제공처의 정책이 적용됩니다.

선택 사항인 AI 가사 자동 모드는 선택된 음악 서비스의 재생 중 서비스 가사와 검색 결과가 없을 때만 Musicord WebView2 프로세스의 음악을 컴퓨터에서 분석합니다. 처음 사용할 때 GitHub와 Hugging Face에서 무결성을 확인한 Whisper 인식 엔진과 모델을 내려받습니다. SoundCloud의 공개 곡 설명에 제공된 언어와 가사 정보를 인식 보정과 다음 줄 표시에 이용할 수 있습니다. 마이크를 사용하거나 음원 조각을 인터넷 서비스로 보내지 않습니다. 현재 곡에서 분석한 자막과 예상 시각은 메모리에서 재사용되며, 인식 지연과 오류가 생길 수 있습니다. AI 모드를 끄거나 일시 정지하거나 곡을 바꾸거나 Musicord를 종료하면 분석을 중단합니다.

음악 서비스의 계정 화면에서 로그아웃할 수 있습니다. Windows 설치된 앱에서 Musicord 제거를 진행하면 Musicord의 로컬 브라우저 프로필, 설정, 재생 상태와 설치 구성 요소를 정리하고 설치 시 변경했던 Discord 파일을 복원합니다. 서비스 자체가 보유한 데이터는 각 서비스의 계정 관리 기능으로 관리해야 합니다.

문의는 [Musicord 지원 저장소](https://github.com/simsim01210-blip/Musicord/issues)에서 할 수 있습니다. 공개 이슈에 비밀번호, 인증 토큰, 쿠키 등 개인정보를 올리지 마세요.
