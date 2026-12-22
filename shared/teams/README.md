# Shared team and block settings

One list of seasons, blocks (chapter and verse ranges), teams with their members, and what's picked
now, shared by every PBEfocus.com site. The list is a Yjs document, merged the same way Score's
sessions are, so changes made on different sites, tabs or devices are all kept.

- `model.js`: the `pbe.teams.v1` shapes as plain data, the changes sites make (putTeam, putBlock,
  remove, select...), helpers such as `toQuizScope`, `withoutNames` for anything a Pathfinder
  receives, and `#teams=` share links that never reach a server.
- `ydoc.js`: the list as a Yjs document (one map per kind of item) and the bridge to plain data.
- `hub.html` + `hub-core.js`: served from pbefocus.com and loaded by each site in a hidden iframe. All
  `*.pbefocus.com` pages are one "site", so browsers give this iframe one storage area whichever
  subdomain embeds it. Hub copies in other tabs talk over a BroadcastChannel. It answers only
  `https://*.pbefocus.com` pages and makes no network calls.
- `client.js`: the site side. Keeps its own copy so a site works offline or if the hub is blocked,
  and Yjs merges that copy into the hub later. Kid views pass `readOnly: true`.

Sites load `../vendor/yjs-bundle.min.js` (the same Yjs build Score uses) and vendor `model.js`,
`ydoc.js` and `client.js`.

## Nothing is lost

- Older copies (the plain format, keys `pbe-teams:v1` and `pbe-teams-cache:v1`) are merged in and
  never deleted.
- A saved copy that can't be read is set aside under `pbe-teams:ydoc:v1:damaged:<time>` before
  anything is saved; if it can't be set aside, nothing is saved over it.
- Every save reads what other tabs saved and merges it first.
- An edit made on one device survives another device deleting the same item meanwhile.

`test/teams-no-loss.test.mjs` checks each of these. Run all tests with `npm test`.
