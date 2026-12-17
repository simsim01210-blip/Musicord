# Musicord

Musicord is a Windows music controller for Discord Stable. It connects to SoundCloud, Spotify and YouTube Music through WebView2 and adds playback controls, library navigation and lyrics to the application's account panel.

The Store installer is being prepared as a traditional desktop installer. It requires an installed Discord Stable client and Microsoft Edge WebView2 Runtime, and changes Discord's startup files to connect the player. Installing may restart Discord. Musicord provides its own removal operation for restoring the original files.

## Source review

This directory contains the source selected for review before public release. It excludes browser profiles, login sessions, local playback data, diagnostic captures, and personal configuration. The checked-in generated adapters and renderer can be regenerated from the source files.

| Component | Upstream and revision |
|---|---|
| Vencord | [a27255465f7c22389c6347a666dce4d70153e520](https://github.com/Vendicated/Vencord/tree/a27255465f7c22389c6347a666dce4d70153e520) |
| Vencord Installer | [v1.5.3, 9c88ad79b1a06a90862eb52d85e1437799b21f26](https://github.com/Vencord/Installer/tree/9c88ad79b1a06a90862eb52d85e1437799b21f26) |
| SpotifyControls and BDFDB | [DevilBro / Mirco Wittrien](https://github.com/mwittrien/BetterDiscordAddons) |
| WebView2 SDK | [Microsoft.Web.WebView2 1.0.4370.26](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26) |

## Licensing

The source files retain their existing notices and license identifiers. The SpotifyControls-derived code is marked GPL-2.0-only. Vencord is GPL-3.0-or-later. The project owner reports obtaining upstream authorization. The exact written authorization and its scope still need to be recorded and reviewed before a combined public release. A source review archive is distinct from an approved distributable release.

## Build

See [BUILD.md](BUILD.md). The Store installer preview is unsigned and intended for development and testing. A release requires signatures, a reviewed source tree, and approval of the code-signing process.

## Code signing policy (proposal)

The project will use a reproducible build from reviewed source control revisions and require authorization of each release. The publisher will choose the signing service after eligibility review and identify the signing certificate and build provenance on the release page. No certificate has been issued for Musicord yet.

## Privacy

Music service credentials and browser sessions are processed through the service's login interface and stored locally in the user's WebView2 profile. The app displays requested music metadata and library contents. Optional lyric search sends song and artist names to LRCLIB. Optional listening activity shares the song and artist with Discord. The artist or album artwork can be fetched through the music provider's content distribution service. The applicable third-party policies are available from [Spotify](https://www.spotify.com/legal/privacy-policy/), [SoundCloud](https://soundcloud.com/pages/privacy), [Google](https://policies.google.com/privacy), and [Discord](https://discord.com/privacy). This policy text is a review draft.
