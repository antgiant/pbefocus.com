import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { htmlToLines, dateLines, sourcesFrom, compare, report } from "../scripts/check-competition-sources.mjs";

const page = `<html><head><style>p{}</style><script>var d="Jan 1";</script></head><body>
<h2>2027 Dates</h2><ul><li>Area Level: January 16, 2027</li><li>Conference &ndash; Feb. 13 at Kirkland SDA</li></ul>
<p>Registration opens soon</p><p>Union<br>March 13 &amp; 14</p><footer>&copy; 2026</footer></body></html>`;

test("htmlToLines splits blocks and drops scripts and styles", () => {
  const lines = htmlToLines(page);
  assert.ok(lines.includes("Area Level: January 16, 2027"));
  assert.ok(lines.includes("Conference - Feb. 13 at Kirkland SDA"));
  assert.ok(lines.includes("March 13 & 14"));
  assert.ok(!lines.some((l) => l.includes('var d')));
});

test("dateLines keeps only lines with a month and day", () => {
  assert.deepEqual(dateLines(htmlToLines(page)), ["Area Level: January 16, 2027", "Conference - Feb. 13 at Kirkland SDA", "March 13 & 14"]);
  assert.deepEqual(dateLines(["Mayor's welcome", "Maybe 5 teams", "Due 1/4/2027"]), ["Due 1/4/2027"]);
});

test("compare reports first checks, changes, sameness and errors", () => {
  const first = compare("u", undefined, { html: page }, "2026-12-22");
  assert.equal(first.kind, "new");
  const same = compare("u", first.entry, { html: page + "<p>no dates here</p>" }, "2026-12-29");
  assert.equal(same.kind, "same");
  const changed = compare("u", first.entry, { html: page.replace("January 16", "January 23") }, "2027-01-05");
  assert.equal(changed.kind, "changed");
  assert.deepEqual(changed.added, ["Area Level: January 23, 2027"]);
  assert.deepEqual(changed.removed, ["Area Level: January 16, 2027"]);
  const failed = compare("u", changed.entry, { error: "HTTP 503" }, "2027-01-12");
  assert.equal(failed.kind, "error");
  assert.equal(failed.entry.hash, changed.entry.hash, "a failed read keeps the last good lines");
});

test("report only asks for review when something changed or failed", () => {
  assert.equal(report([{ kind: "same", url: "a" }], "2026-12-22").needsReview, false);
  const r = report([{ kind: "changed", url: "a", added: ["Feb 13 <b>"], removed: [] }], "2026-12-22");
  assert.equal(r.needsReview, true);
  assert.match(r.text, /Feb 13 &lt;b&gt;/);
});

test("the data file is well formed and every source is watched", () => {
  const data = JSON.parse(readFileSync(new URL("../data/competitions.json", import.meta.url), "utf8"));
  const levels = new Set(["area", "conference", "union", "division"]);
  for (const e of data.events) {
    assert.ok(levels.has(e.level), `level of ${e.host}`);
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `date of ${e.host}`);
    if (e.endDate) assert.ok(e.endDate >= e.date, `end date of ${e.host}`);
    assert.match(e.source, /^https:\/\//, `source of ${e.host}`);
    if (e.level === "area" || e.level === "conference") {
      assert.ok(data.events.some((u) => u.level === "union" && u.host === e.union), `union of ${e.host}`);
      assert.ok(data.conferences.some((c) => c.name === e.host && c.union === e.union), `${e.host} is in the conference list`);
    }
    if (e.level === "union") assert.ok(data.conferences.some((c) => c.union === e.host), `${e.host} is a union in the conference list`);
    if (e.map === false || e.mapQuery) assert.ok(e.place, `${e.host} has a place for its map setting`);
  }
  const names = data.conferences.map((c) => c.name);
  assert.equal(new Set(names).size, names.length, "each conference is listed once");
  for (const p of data.notPostedYet) assert.ok(data.conferences.some((c) => c.name === p.host && c.union === p.union), `${p.host} is in the conference list`);
  const sources = sourcesFrom(data);
  for (const e of [...data.events, ...data.notPostedYet]) assert.ok(sources.includes(e.source));
});
