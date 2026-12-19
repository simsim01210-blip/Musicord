# Musicord heart service

The service uses a Cloudflare Worker, D1 for unique likes and session records, and hibernating Durable Object WebSockets for live inbox notifications. The desktop client connects only when a user chooses to link their Discord account. A user's first heart on a recipient's selected song is stored as a unique `(sender_id, recipient_id, song_hash)` row. Duplicate or concurrent requests do not generate another notification.

## Local verification

```sh
npm ci
npm test
```

The integration test runs the actual Worker in Miniflare with an isolated database. It checks concurrent duplicate submissions, recipient-only inboxes, WebSocket delivery, acknowledgment, track changes, expired or unshared availability, and one-time authorization redemption. The OAuth provider exchange itself requires a registered Discord application.

## Production setup

1. Create a Discord developer application with the redirect URI `https://musicord-api.lil0ri.com/auth/callback`. No bot permissions are required. The application uses the `identify` scope only.
2. Authorize Wrangler for the owner's Cloudflare account and create a D1 database called `musicord-hearts`. Set its identifier in `wrangler.jsonc`. The configured custom domain belongs to the existing `lil0ri.com` zone.
3. Deploy the Worker and apply its D1 migrations. Configure the public `DISCORD_CLIENT_ID` in `wrangler.jsonc`. The server uses S256 PKCE for the OAuth authorization code exchange. Discord supports that exchange without a client secret. Generate a random 32-byte hexadecimal `AUTH_THROTTLE_KEY` for the server's ephemeral abuse-prevention hashes and store it through Wrangler secrets. Never commit it to source or embed it in an installer.

```sh
npx wrangler d1 create musicord-hearts
npx wrangler d1 migrations apply musicord-hearts --remote
npx wrangler deploy
npx wrangler secret put AUTH_THROTTLE_KEY
```

Verify `https://musicord-api.lil0ri.com/health` reports `authConfigured: true`, then test a real Discord account authorization and notification between two consenting accounts. The client opens the official Discord authorization page once on first launch if the current Discord account is unconnected, and on subsequent explicit connection requests. The user may decline the consent and use playback normally. Session credentials are encrypted using Electron safeStorage. D1 stores the verified Discord user ID/display name, session hash, currently shared song hash and unique like/acknowledgment records. Discord OAuth access tokens are used only for identity verification and are not stored. Disconnect revokes the current session, clears its availability and closes the notification stream. Active song availability expires after 150 seconds without a heartbeat.
