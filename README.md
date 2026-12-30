# pbefocus.com
The home for pbefocus.com

## Shared branding

`brand.css` is the family's visual identity layer: one accent color per site (quiz ruby,
karaoke charcoal, coach gold, flashcards violet, score keeper navy; pbefocus.com keeps the family teal), the accent
bar, header lockup (each tool leads with its own mark; the home page keeps the PBEfocus.com logo), nav dots and
button fills. Each page sets `<html data-site="...">` and
links `brand.css` after its own stylesheet.

This repo is the **source of truth**. `quiz.pbefocus.com`, `karaoke.pbefocus.com`, `coach.pbefocus.com` and `flashcards.pbefocus.com` carry a
vendored copy at `assets/css/brand.css` (same-origin, so their service workers cache it for
offline use). After editing `brand.css`, run `node scripts/sync-brand.mjs` to copy it to the
sibling checkouts, and `node scripts/sync-brand.mjs --check` to see whether any copy drifted.

Per-site marks live in `assets/marks/` (used on the home page cards); the same artwork ships in
each tool repo as `assets/site-mark*.svg`.

## Competition dates

`dates.html` lists the season's PBE competition dates (area, conference, union and division finals),
read from `data/competitions.json`. Each entry links to the conference, union or division page it came
from, and each place links to Google Maps (`mapQuery` overrides the search; `map: false` turns it off).
The "Find your conference" picker lists every NAD conference (the `conferences` list), with or without
posted dates, and shows that conference's own schedule. The pick is kept in pbefocus.com's storage under
`pbe-dates:conference:v1`, apart from the shared team list's keys. A map shows where the tests are, and each test there links to the higher levels it leads to; an agenda under it lists every test by date. Map dots are placed from each
entry's `lat`/`lng` (the town is enough) with `shared/dates/projection.js`, on a map of North America
in `data/map-north-america.json` that `scripts/build-dates-map.mjs` built from us-atlas and world-atlas
(Natural Earth). Each state and province takes the pattern of the most local level with dates there (area, conference, union, or only the division finals; each conference's `territory` lists its states, whole states only), one pattern per level so the level reads without color. Tapping one lists its tests and the conferences that haven't posted. Tests with no exact place are listed in their state (an event's or site's `state`), or else across their conference's or union's states. The map loads nothing from other sites. Conferences with several area sites get a
second picker for the area. Flash Cards reads this file to suggest a first testing date and lists the dates by location (each union with its conferences, then the division finals), so every area and conference entry needs its `union`, every conference in the `conferences` list its `division` (NAD for all the North American unions) and every division entry its `division`; a test checks it. The **Check PBE competition dates** workflow runs every Monday (or by hand from the Actions tab):
`scripts/check-competition-sources.mjs` reads every source page, keeps the lines that look like dates,
and compares them with last week's (`data/competition-sources-state.json`). It also follows calendar
PDFs and calendar pictures the page links to (read with `pdftotext`, or OCR with `tesseract` for
pictures and picture-only PDFs, like Florida's and Upper Columbia's calendars), embedded Google
Calendars and `.ics` links, and keeps their PBE lines. When something changed it
opens or updates a pull request on the `competition-check` branch with what changed. Update
`data/competitions.json` on that branch to match, then merge to put it live. The workflow never edits
the dates itself.

If the repository doesn't allow Actions to open pull requests (Settings > Actions > General >
"Allow GitHub Actions to create and approve pull requests"), it opens an issue with the same report instead.

A Windows PC can back up the weekly check: `scripts/pc/pbe-dates-pc-check.ps1` turns the check back on if GitHub pauses it after 60 quiet days, and checks from the PC the pages GitHub couldn't read, reporting on one GitHub issue. Setup is in [`scripts/pc/README.md`](scripts/pc/README.md).
