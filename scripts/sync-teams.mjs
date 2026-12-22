#!/usr/bin/env node
// Copies the shared team and block code (shared/teams) and the Yjs build it needs into the sibling
// site repos, the same way sync-brand.mjs copies brand.css. Sites keep their own copy so the code is
// same-origin and works offline from their own service worker.
//
//   node scripts/sync-teams.mjs            copy to every sibling checkout that exists
//   node scripts/sync-teams.mjs --check    exit 1 if any copy has drifted (no writes)
//
// Sibling checkouts are expected next to this one; override with QUIZ_DIR / KARAOKE_DIR / COACH_DIR /
// FLASHCARDS_DIR / SCORE_DIR. Only sites that already have their teams folder are updated, so a site
// takes part once its first copy is added by hand.
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const MODULES = ["model.js", "ydoc.js", "client.js", "drafts.js", "builders.js", "seasons.js"];
const LICENSES = ["yjs", "lib0", "y-indexeddb"];
// Where each site keeps things. Score already ships the same Yjs build, so it gets none copied.
function layout({ js, css, vendor }) {
  return [
    ...MODULES.map((name) => [`shared/teams/${name}`, `${js}/${name}`]),
    ["shared/teams/builders.css", `${css}/pbe-builders.css`],
    ...(vendor ? [["shared/vendor/yjs-bundle.min.js", `${vendor}/yjs-bundle.min.js`]] : []),
    ...LICENSES.map((name) => [`licenses/${name}/LICENSE`, `licenses/${name}/LICENSE`]),
  ];
}
const ASSETS = { js: "assets/js/teams", css: "assets/css", vendor: "assets/vendor" };
const sites = [
  { dir: process.env.QUIZ_DIR || path.join(root, "..", "quiz_pbefocus_com"), ...ASSETS },
  { dir: process.env.KARAOKE_DIR || path.join(root, "..", "karaoke_pbefocus_com"), ...ASSETS },
  { dir: process.env.COACH_DIR || path.join(root, "..", "coach_pbefocus_com"), ...ASSETS },
  { dir: process.env.FLASHCARDS_DIR || path.join(root, "..", "flashcards_pbefocus_com"), ...ASSETS },
  { dir: process.env.SCORE_DIR || path.join(root, "..", "score_pbefocus_com"), js: "scripts/teams", css: "css", vendor: null },
];

let drifted = 0;
for (const site of sites) {
  const enrolled = await fs.stat(path.join(site.dir, site.js)).then(() => true, () => false);
  if (!enrolled) continue;
  for (const [from, to] of layout(site)) {
    const source = await fs.readFile(path.join(root, from));
    const target = path.join(site.dir, to);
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
