#!/usr/bin/env node
// Copies the shared team and block code (shared/teams) and the Yjs build it needs into the sibling
// site repos, the same way sync-brand.mjs copies brand.css. Sites keep their own copy so the code is
// same-origin and works offline from their own service worker.
//
//   node scripts/sync-teams.mjs            copy to every sibling checkout that exists
//   node scripts/sync-teams.mjs --check    exit 1 if any copy has drifted (no writes)
//
// Sibling checkouts are expected next to this one; override with QUIZ_DIR / KARAOKE_DIR / COACH_DIR /
// FLASHCARDS_DIR / SCORE_DIR. Only sites that already have assets/js/teams/ are updated, so a site
// takes part once its first copy is added by hand.
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const sites = [
  process.env.QUIZ_DIR || path.join(root, "..", "quiz_pbefocus_com"),
  process.env.KARAOKE_DIR || path.join(root, "..", "karaoke_pbefocus_com"),
  process.env.COACH_DIR || path.join(root, "..", "coach_pbefocus_com"),
  process.env.FLASHCARDS_DIR || path.join(root, "..", "flashcards_pbefocus_com"),
];
const FILES = [
  ["shared/teams/model.js", "assets/js/teams/model.js"],
  ["shared/teams/ydoc.js", "assets/js/teams/ydoc.js"],
  ["shared/teams/client.js", "assets/js/teams/client.js"],
  ["shared/teams/drafts.js", "assets/js/teams/drafts.js"],
  ["shared/teams/builders.js", "assets/js/teams/builders.js"],
  ["shared/teams/builders.css", "assets/css/pbe-builders.css"],
  ["shared/vendor/yjs-bundle.min.js", "assets/vendor/yjs-bundle.min.js"],
  ["licenses/yjs/LICENSE", "licenses/yjs/LICENSE"],
  ["licenses/lib0/LICENSE", "licenses/lib0/LICENSE"],
  ["licenses/y-indexeddb/LICENSE", "licenses/y-indexeddb/LICENSE"],
];

let drifted = 0;
for (const site of sites) {
  const enrolled = await fs.stat(path.join(site, "assets", "js", "teams")).then(() => true, () => false);
  if (!enrolled) continue;
  for (const [from, to] of FILES) {
    const source = await fs.readFile(path.join(root, from));
    const target = path.join(site, to);
    const have = await fs.readFile(target).catch(() => null);
    if (have && have.equals(source)) {
      console.log(`up to date  ${target}`);
    } else if (check) {
      drifted++;
      console.log(`DRIFTED     ${target}${have === null ? " (missing)" : ""}`);
    } else {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, source);
      console.log(`copied      ${target}`);
    }
  }
}
if (drifted) process.exit(1);
