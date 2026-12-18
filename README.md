# Musicord

Musicord is a Windows music controller for Discord Stable. It connects to SoundCloud, Spotify and YouTube Music through WebView2 and adds playback controls, library navigation and lyrics to the application's account panel.

The Store installer is being prepared as a traditional desktop installer. It requires an installed Discord Stable client and Microsoft Edge WebView2 Runtime, and changes Discord's startup files to connect the player. Installing may restart Discord. Musicord provides its own removal operation for restoring the original files.

The lightweight standalone installer fetches the pinned Vencord Installer CLI over HTTPS during installation, verifies its SHA-256 digest before execution, and removes the downloaded tool after use. An internet connection is required. The Store preview continues to bundle its pinned installer dependency. Musicord may clear its WebView2 disk and CacheStorage caches when they exceed 128 MiB during an idle period. Account cookies and local account storage are retained.

The optional `AI 가사 자동` lyrics mode runs local recognition only after provider and LRCLIB lyrics are unavailable. It downloads about 64 MB of verified engine and model files on first use, uses two inference threads, and releases the worker on pause or track change. Audio capture is limited to Musicord's WebView2 process tree (Windows build 20348 or newer). Protected or otherwise unavailable audio may not be capturable. Creator-provided SoundCloud lyric sheets can provide a next-line preview when a confident match is found. Previously analyzed parts of the current song are cached in memory for replay. Generated captions are estimates and arrive after the audio has been heard.

## Source review

This directory contains the source selected for review before public release. It excludes browser profiles, login sessions, local playback data, diagnostic captures, and personal configuration. The checked-in generated adapters and renderer can be regenerated from the source files.

| Component | Upstream and revision |
|---|---|
| Vencord | [a27255465f7c22389c6347a666dce4d70153e520](https://github.com/Vendicated/Vencord/tree/a27255465f7c22389c6347a666dce4d70153e520) |
| Vencord Installer | [v1.5.3, 9c88ad79b1a06a90862eb52d85e1437799b21f26](https://github.com/Vencord/Installer/tree/9c88ad79b1a06a90862eb52d85e1437799b21f26) |
| SpotifyControls and BDFDB | [DevilBro / Mirco Wittrien](https://github.com/mwittrien/BetterDiscordAddons) |
| WebView2 SDK | [Microsoft.Web.WebView2 1.0.4370.26](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26) |
| Optional local recognition engine | [whisper.cpp v1.7.6 (MIT)](https://github.com/ggml-org/whisper.cpp/tree/v1.7.6), [multilingual base Q5_1 model](https://huggingface.co/ggerganov/whisper.cpp/tree/f281eb45af861ab5e5297d23694b7d46e090c02c) |

## Licensing

The source files retain their existing notices and license identifiers. The SpotifyControls-derived code is marked GPL-2.0-only. Vencord is GPL-3.0-or-later. The project owner reports obtaining upstream authorization. The exact written authorization and its scope still need to be recorded and reviewed before a combined public release. A source review archive is distinct from an approved distributable release.

## Build

See [BUILD.md](BUILD.md). The Store installer preview is unsigned and intended for development and testing. A release requires signatures, a reviewed source tree, and approval of the code-signing process.

## Code signing policy (proposal)

The project will use a reproducible build from reviewed source control revisions and require authorization of each release. The publisher will choose the signing service after eligibility review and identify the signing certificate and build provenance on the release page. No certificate has been issued for Musicord yet.

## Privacy

See the [Musicord privacy statement (English and Korean)](PRIVACY.md) for the current release review, local data handling, third-party services and removal options.
