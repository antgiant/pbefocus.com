# Shared team and block settings

One list of seasons, blocks (chapter and verse ranges), teams (numbered roster slots, no names) and the
current pick, shared by every PBEfocus.com site on the same device.

- `model.js`: the `pbe.teams.v1` format, merging (newest item wins, deletions kept), helpers such as
  `toQuizScope`, and `#teams=` share links that never reach a server.
- `hub.html` + `hub-core.js`: served from pbefocus.com and loaded by each site in a hidden iframe. Every
  `*.pbefocus.com` page is the same "site", so browsers give this iframe one storage area whichever
  subdomain embeds it. It answers only `https://*.pbefocus.com` pages and makes no network calls.
- `client.js`: the site side. Keeps its own cached copy so a site works offline or if the hub is
  blocked, and catches the hub up later. Kid views pass `readOnly: true`: they can change the pick but
  not the teams or blocks.

Sites vendor `model.js` and `client.js` (like `brand.css`). Tests: `npm test`.
