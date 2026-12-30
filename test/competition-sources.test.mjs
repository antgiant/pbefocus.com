import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  htmlToLines,
  dateLines,
  pbeLines,
  icsLines,
  linkedSources,
  kindOf,
  pdfLines,
  sourcesFrom,
  compare,
  report,
  failingSources,
  hasDates,
  linkedLinesFrom,
} from "../scripts/check-competition-sources.mjs";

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
  const lines = (html) => ({ lines: dateLines(htmlToLines(html)) });
  const first = compare("u", undefined, lines(page), "2026-12-22");
  assert.equal(first.kind, "new");
  const same = compare("u", first.entry, lines(page + "<p>no dates here</p>"), "2026-12-29");
  assert.equal(same.kind, "same");
  const changed = compare("u", first.entry, lines(page.replace("January 16", "January 23")), "2027-01-05");
  assert.equal(changed.kind, "changed");
  assert.deepEqual(changed.added, ["Area Level: January 23, 2027"]);
  assert.deepEqual(changed.removed, ["Area Level: January 16, 2027"]);
  const failed = compare("u", changed.entry, { error: "HTTP 503" }, "2027-01-12");
  assert.equal(failed.kind, "error");
  assert.equal(failed.entry.hash, changed.entry.hash, "a failed read keeps the last good lines");
});

test("pbeLines keeps PBE lines, the sites under them and the month above", () => {
  const lines = ["JANUARY 2027", "24 West Council Meeting", "30 Area Level PBE", "South Zone C (Miami Temple)", "Central (Orlando Filipino)", "FEBRUARY 2027", "1 Club of the Year deadline", "2 Drill training", "3 Camporee", "4 Fun day", "5 Retreat", "27 State Level PBE (FLEC)"];
  assert.deepEqual(pbeLines(lines, 2), ["JANUARY 2027", "30 Area Level PBE", "South Zone C (Miami Temple)", "Central (Orlando Filipino)", "FEBRUARY 2027", "27 State Level PBE (FLEC)"]);
});

test("icsLines keeps PBE events with their date and place", () => {
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270116\r\nSUMMARY:Area PBE\r\nLOCATION:Forest Park SDA\\, Everett\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270120T190000Z\r\nSUMMARY:Board meeting\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270213\r\nSUMMARY:Conference test\r\nDESCRIPTION:Pathfinder Bible\r\n  Experience conference level\r\nEND:VEVENT\r\nEND:VCALENDAR";
  assert.deepEqual(icsLines(ics), ["2027-01-16 | Area PBE | Forest Park SDA, Everett", "2027-02-13 | Conference test"]);
});

test("linkedSources finds embedded Google Calendars, calendar links and calendar PDFs", () => {
  const html = `<iframe src="https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com&amp;ctz=America%2FLos_Angeles"></iframe>
    <a href="/docs/pathfinder-adventurer-calendar-2026-2027.pdf">Download</a> <a href="/menu.pdf">Lunch menu</a>
    <a href="/forms/x.pdf"><span>PBE dates</span></a> <a href="webcal://example.org/club.ics">Subscribe</a>
    <a href="https://cdn.example.org/Club_Ministries_Calendar_2026_27.jpg">Download</a> <a href="/team.jpg">Our team</a>`;
  assert.deepEqual(linkedSources(html, "https://floridaconference.com/pathfinder-adventurer-calendar/"), [
    { kind: "calendar", url: "https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics" },
    { kind: "pdf", url: "https://floridaconference.com/docs/pathfinder-adventurer-calendar-2026-2027.pdf" },
    { kind: "pdf", url: "https://floridaconference.com/forms/x.pdf" },
    { kind: "calendar", url: "https://example.org/club.ics" },
  ]);
  assert.deepEqual(linkedSources(`<a href="https://cdn.example.org/Club_Ministries_Calendar_2026_27.jpg">Download</a> <a href="/team.jpg">Our team</a>`, "https://example.org/"), [
    { kind: "image", url: "https://cdn.example.org/Club_Ministries_Calendar_2026_27.jpg" },
  ]);
});

test("kindOf tells pages, PDFs, pictures and calendars apart", () => {
  assert.equal(kindOf("application/octet-stream", Buffer.from("%PDF-1.7 ...")), "pdf");
  assert.equal(kindOf("text/plain", Buffer.from("BEGIN:VCALENDAR")), "calendar");
  assert.equal(kindOf("text/html; charset=utf-8", Buffer.from("<!doctype html>")), "html");
  assert.equal(kindOf("image/png", Buffer.from("\x89PNG")), "image");
  assert.equal(kindOf("image/gif", Buffer.from("GIF89a")), null);
});

let haveOcr = true;
try {
  execFileSync("tesseract", ["--version"], { stdio: "ignore" });
  execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
} catch {
  haveOcr = false;
}
test("pdfLines reads a calendar PDF that is only a picture with OCR", { skip: !haveOcr && "tesseract or pdftoppm is not installed" }, async () => {
  const lines = pbeLines(await pdfLines(readFileSync(new URL("./fixtures/picture-calendar.pdf", import.meta.url))));
  assert.ok(lines.includes("JANUARY 2027"));
  assert.ok(lines.some((l) => /Area Level PBE/.test(l)));
  assert.ok(lines.some((l) => /Miami Temple/.test(l)));
  assert.ok(lines.some((l) => /State Level PBE \(FLEC/.test(l)));
});

test("report only asks for review when something changed or failed", () => {
  assert.equal(report([{ kind: "same", url: "a" }], "2026-12-22").needsReview, false);
  const r = report([{ kind: "changed", url: "a", added: ["Feb 13 <b>"], removed: [] }], "2026-12-22");
  assert.equal(r.needsReview, true);
  assert.match(r.text, /Feb 13 &lt;b&gt;/);
});

test("the PC check only takes the sources GitHub could not read, and reports a repeat failure once", () => {
  const github = { pages: { a: { failures: 0 }, b: { failures: 2, lastError: "HTTP 403" } } };
  assert.deepEqual(failingSources(["a", "b", "c"], github), ["b"]);
  assert.deepEqual(failingSources(["a"], null), []);
  const first = report([{ kind: "error", url: "b", error: "HTTP 403", failures: 1 }], "2026-12-22", { fromPc: true });
  assert.equal(first.needsReview, true);
  assert.match(first.text, /PC check/);
  const again = report([{ kind: "error", url: "b", error: "HTTP 403", failures: 2 }], "2026-12-22", { fromPc: true });
  assert.equal(again.needsReview, false);
  assert.equal(report([{ kind: "error", url: "b", error: "HTTP 403", failures: 2 }], "2026-12-22").needsReview, true);
});

test("every conference names the states or provinces it covers, and the map has their shapes", () => {
  const data = JSON.parse(readFileSync(new URL("../data/competitions.json", import.meta.url), "utf8"));
  const map = JSON.parse(readFileSync(new URL("../data/map-north-america.json", import.meta.url), "utf8"));
  const offMap = ["AK", "HI", "BM"]; // Alaska, Hawaii and Bermuda are off the map
  for (const c of data.conferences) {
    assert.ok(Array.isArray(c.territory) && c.territory.length, `${c.name} has no territory`);
    for (const code of c.territory) assert.ok(map.regions[code] || offMap.includes(code), `${c.name}: no map shape for ${code}`);
  }
  for (const e of data.events) for (const s of [e, ...(e.sites || [])]) if (s.state) assert.ok(map.regions[s.state], `${e.host}: no map shape for ${s.state}`);
  for (const r of Object.values(map.regions)) assert.ok(r.name && r.d && r.x >= 0 && r.y >= 0, r.name);
});

test("linked files only count when they hold dates, and a failed download keeps last week's lines", () => {
  assert.equal(hasDates(["Pathfinder Bible Experience", "Statement of Integrity", "Date:______"]), false);
  assert.equal(hasDates(["JANUARY 2027", "30 PBE Area Level"]), true);
  assert.equal(hasDates(["PBE area test Feb. 6"]), true);
  const previous = { lines: ["Feb 6 area", "[pdf a.org/cal.pdf] JANUARY 2027", "[pdf a.org/cal.pdf] 30 PBE", "[image b.org/x.png] March 2027"] };
  assert.deepEqual(linkedLinesFrom(previous, "a.org/cal.pdf"), ["[pdf a.org/cal.pdf] JANUARY 2027", "[pdf a.org/cal.pdf] 30 PBE"]);
  assert.deepEqual(linkedLinesFrom(undefined, "a.org/cal.pdf"), []);
});

test("a page that suddenly has no dates counts as unreadable, not as every date removed", () => {
  const previous = { hash: "x", lines: ["Jan 16 area", "Feb 13 conference"], failures: 0 };
  const r = compare("u", previous, { lines: [] }, "2026-12-22");
  assert.equal(r.kind, "error");
  assert.match(r.error, /no dates/);
  assert.deepEqual(r.entry.lines, previous.lines);
  assert.equal(compare("u", undefined, { lines: [] }, "2026-12-22").kind, "new");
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

test("the map projection puts North American places on the map and leaves others off", async () => {
  const { project, onMap, WIDTH, HEIGHT } = await import("../shared/dates/projection.js");
  assert.ok(onMap(-86.5867, 34.7262), "Huntsville, AL");
  assert.ok(onMap(-122.196, 47.664), "Kirkland, WA");
  assert.ok(onMap(-80.0534, 26.7153), "West Palm Beach, FL");
  assert.ok(!onMap(-1.7197, 52.4539), "Birmingham, England");
  const [wx] = project(-122.196, 47.664);
  const [ex] = project(-76.9958, 39.0697);
  assert.ok(wx < ex, "west is left of east");
  const [, ny] = project(-94.37, 44.89);
  const [, sy] = project(-80.19, 25.76);
  assert.ok(ny < sy, "north is above south");
  const map = JSON.parse(readFileSync(new URL("../data/map-north-america.json", import.meta.url), "utf8"));
  assert.equal(map.width, WIDTH);
  assert.equal(map.height, HEIGHT);
  for (const part of ["land", "borders", "states"]) assert.match(map[part], /^M[\d.,LMZ-]+$/);
});

test("every event that has a place on the map has its coordinates with it", () => {
  const data = JSON.parse(readFileSync(new URL("../data/competitions.json", import.meta.url), "utf8"));
  for (const e of data.events) {
    for (const s of e.sites || [e]) {
      if (s.lat == null && s.lng == null) continue;
      assert.ok(s.place, `${e.host} has a place where it has coordinates`);
      assert.ok(Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180, `${e.host} coordinates`);
    }
  }
});

test("every event can be placed by location, which Flash Cards uses to sort the posted dates", () => {
  const data = JSON.parse(readFileSync(new URL("../data/competitions.json", import.meta.url), "utf8"));
  for (const e of data.events) {
    assert.ok(String(e.host || "").trim(), "an event has a host");
    if (e.level === "area" || e.level === "conference") assert.ok(String(e.union || "").trim(), `${e.host} (${e.level}) names its union`);
    if (e.level === "division") assert.ok(String(e.division || "").trim(), `${e.host} names its division`);
  }
  for (const c of data.conferences) assert.ok(data.events.some((e) => e.level === "division" && e.division === c.division), `${c.name} names a division that has finals`);
});
