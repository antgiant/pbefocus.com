#!/usr/bin/env node
// Weekly check of the pages that data/competitions.json gets its PBE competition dates from.
//
// For each source page it keeps the lines that look like dates (a month and a day). It also follows
// what the page points to, because many conferences post their dates somewhere else:
//   - calendar PDFs linked from the page (by a link name or file name about calendars, dates or PBE).
//     Their text is read with pdftotext; a PDF that is only a picture is read with OCR (tesseract,
//     in its "one column of lines" mode, which keeps each day number on the line with its event).
//   - calendar pictures linked from the page (.jpg, .png, .webp), read with OCR.
//   - Google Calendars embedded in the page, and .ics calendar links, read as calendar data.
// From PDFs and calendars it keeps the PBE lines (with a few lines after each, where the sites are).
// Then it compares everything with what it saw last time (data/competition-sources-state.json).
//
// It never edits the dates themselves: it writes a report of what changed so a person can update
// data/competitions.json before anything goes live.
//
//   node scripts/check-competition-sources.mjs                 check every source, update the state file,
//                                                              write the report to competition-report.md
//   node scripts/check-competition-sources.mjs --report FILE   write the report somewhere else
//
// The Windows PC check (scripts/pc/pbe-dates-pc-check.ps1) also uses:
//   --state FILE           keep the comparison state in FILE instead of the repository's state file
//   --only-failing FILE    check only the sources that GitHub's last check (state FILE) could not read
//   --from-pc              word the report for the PC check, and only report a source the PC also
//                          can't read the first time it fails, so the same failure isn't reported weekly
//   --status FILE          write needs_review=true or needs_review=false to FILE
//
// PDFs need poppler-utils (pdftotext, pdftoppm) and tesseract-ocr installed; the workflow installs them.
// Exit code is 0 whether or not anything changed; the workflow decides from the report what to do.
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(root, "data", "competitions.json");
const STATE = path.join(root, "data", "competition-sources-state.json");
const USER_AGENT = "pbefocus.com competition date checker (+https://pbefocus.com/dates.html)";
const MAX_LINKED = 4; // PDFs and calendars followed from one page
const MAX_BYTES = 25_000_000;
const PBE = /\bPBE\b|bible\s+experience/i;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "..." };
const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);

/** Page HTML to plain text lines, one per block (paragraph, list item, table cell, heading). */
export function htmlToLines(html) {
  const text = decode(
    String(html)
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|hr)\b[^>]*>/gi, "\n")
      .replace(/<\/?(p|div|li|ul|ol|tr|td|th|table|section|article|header|footer|h[1-6]|dt|dd|blockquote)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  );
  return textToLines(text);
}

export const textToLines = (text) =>
  String(text)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

const MONTH_DAY = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+\d{1,2}\b/i;
const NUMERIC_DATE = /\b\d{1,2}\/\d{1,2}\/(20)?2\d\b/;

const cut = (line) => (line.length > 240 ? line.slice(0, 237) + "..." : line);
function unique(lines) {
  const seen = new Set();
  return lines.filter((l) => (seen.has(l) ? false : seen.add(l)));
}

/** The lines that look like dates, with long lines cut down, duplicates dropped, order kept. */
export function dateLines(lines) {
  return unique(lines.filter((line) => MONTH_DAY.test(line) || NUMERIC_DATE.test(line)).map(cut));
}

const MONTH_HEADING = /^(january|february|march|april|may|june|july|august|september|october|november|december)\s+20\d\d\b/i;

/** For PDFs and calendars: each line about PBE, with the few lines after it (where sites are listed)
 *  and the month heading above it, since calendar PDFs often give only the day number. */
export function pbeLines(lines, after = 4) {
  const keep = new Set();
  let heading = -1;
  lines.forEach((line, i) => {
    if (MONTH_HEADING.test(line)) heading = i;
    if (!PBE.test(line)) return;
    if (heading >= 0) keep.add(heading);
    for (let j = i; j <= Math.min(lines.length - 1, i + after); j++) keep.add(j);
  });
  return unique([...keep].sort((a, b) => a - b).map((i) => cut(lines[i])));
}

/** Calendar data (.ics) to one line per PBE event: "2027-01-30 | summary | location". */
export function icsLines(text) {
  const unfolded = String(text).replace(/\r?\n[ \t]/g, "");
  const out = [];
  for (const block of unfolded.split(/BEGIN:VEVENT/).slice(1)) {
    const body = block.split(/END:VEVENT/)[0];
    const field = (name) => {
      const m = body.match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, "m"));
      return m ? m[1].replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim() : "";
    };
    const summary = field("SUMMARY");
    if (!PBE.test(`${summary} ${field("DESCRIPTION")}`)) continue;
    const start = field("DTSTART").replace(/^(\d{4})(\d{2})(\d{2}).*$/, "$1-$2-$3");
    out.push(cut([start, summary, field("LOCATION")].filter(Boolean).join(" | ")));
  }
  return unique(out.sort());
}

const CALENDARISH = /calendar|schedule|dates|pbe|bible.?experience/i;

/** What a page points to that may hold its dates: Google Calendar embeds, .ics links, and calendar
 *  PDFs and pictures (a link whose address or words are about a calendar, schedule, dates or PBE). */
export function linkedSources(html, base) {
  const found = [];
  const add = (kind, url) => {
    try {
      const u = new URL(decode(url), base);
      const href = u.protocol === "webcal:" ? "https:" + u.href.slice("webcal:".length) : u.href;
      if (!/^https?:/.test(href)) return;
      if (!found.some((f) => f.url === href)) found.push({ kind, url: href });
    } catch {
      // not a usable address
    }
  };
  const page = String(html);
  for (const m of page.matchAll(/calendar\.google\.com\/calendar\/(?:u\/\d+\/)?embed\?([^"'\s<>]+)/gi)) {
    const params = new URLSearchParams(decode(m[1]));
    for (const id of params.getAll("src")) add("calendar", `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`);
  }
  for (const m of page.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, " ");
    if (/^webcal:|\.ics(\?|#|$)/i.test(href)) add("calendar", href);
    else if (/\.pdf(\?|#|$)/i.test(href) && CALENDARISH.test(`${href} ${label}`)) add("pdf", href);
    else if (/\.(jpe?g|png|webp)(\?|#|$)/i.test(href) && CALENDARISH.test(`${href} ${label}`)) add("image", href);
  }
  return found.slice(0, MAX_LINKED);
}

/** A picture's text, read with OCR. */
export async function imageLines(bytes, { exec = run } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pbe-img-"));
  try {
    const file = path.join(dir, "in.img");
    await fs.writeFile(file, bytes);
    const { stdout } = await exec("tesseract", [file, "stdout", "--psm", "4"], { maxBuffer: 20_000_000 });
    return textToLines(stdout);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** A PDF's text; when it has none (a scanned or designed picture), its pages read with OCR. */
export async function pdfLines(bytes, { exec = run } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "pbe-pdf-"));
  try {
    const file = path.join(dir, "in.pdf");
    await fs.writeFile(file, bytes);
    const { stdout } = await exec("pdftotext", ["-layout", file, "-"], { maxBuffer: 20_000_000 });
    let text = stdout;
    if (text.replace(/\s/g, "").length < 40) {
      await exec("pdftoppm", ["-r", "300", "-png", "-l", "12", file, path.join(dir, "page")]);
      const pages = (await fs.readdir(dir)).filter((f) => f.startsWith("page") && f.endsWith(".png")).sort();
      const parts = [];
      for (const page of pages) {
        const { stdout: ocr } = await exec("tesseract", [path.join(dir, page), "stdout", "--psm", "4"], { maxBuffer: 20_000_000 });
        parts.push(ocr);
      }
      text = parts.join("\n");
    }
    return textToLines(text);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export const hashLines = (lines) => createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);

/** Every source page named in the data file, once each, in a stable order. */
export function sourcesFrom(data) {
  const urls = new Set();
  for (const e of data.events || []) if (e.source) urls.add(e.source);
  for (const e of data.notPostedYet || []) if (e.source) urls.add(e.source);
  for (const url of data.watchAlso || []) urls.add(url);
  return [...urls].sort();
}

/** The sources a state file (GitHub's last check) says could not be read, in the given order. */
export function failingSources(urls, state) {
  return urls.filter((url) => (state?.pages?.[url]?.failures || 0) > 0);
}

/** Lines in `after` that were not in `before`, and the other way round. */
export function lineDiff(before, after) {
  const a = new Set(before);
  const b = new Set(after);
  return { added: after.filter((l) => !a.has(l)), removed: before.filter((l) => !b.has(l)) };
}

/** Compare one check ({ lines } or { error }) against the last state; returns the new state entry and what to report. */
export function compare(url, previous, result, today) {
  if (result.error) {
    const failures = (previous?.failures || 0) + 1;
    return { entry: { ...(previous || {}), failures, lastError: result.error }, kind: "error", url, error: result.error, failures };
  }
  // A page that had dates and now has none was most likely blocked or half-loaded this time, so it
  // counts as unreadable (keeping last time's lines) rather than as every date being removed
  if (previous?.lines?.length && !result.lines.length) {
    return compare(url, previous, { error: `came back with no dates (it had ${previous.lines.length} lines last time)` }, today);
  }
  const lines = result.lines;
  const hash = hashLines(lines);
  const entry = { hash, checked: today, failures: 0, lines };
  const notes = result.notes || [];
  if (!previous || !previous.hash) return { entry, kind: "new", url, lines, notes };
  if (previous.hash === hash) return { entry: { ...entry, changed: previous.changed }, kind: "same", url, notes };
  return { entry: { ...entry, changed: today }, kind: "changed", url, notes, ...lineDiff(previous.lines || [], lines) };
}

const quote = (line) => "    " + line.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;"));

/** The Markdown report for the pull request (or issue) the workflow opens. */
export function report(results, today, { fromPc = false } = {}) {
  const changed = results.filter((r) => r.kind === "changed");
  const fresh = results.filter((r) => r.kind === "new");
  const errors = results.filter((r) => r.kind === "error");
  const errorsToReport = fromPc ? errors.filter((r) => r.failures === 1) : errors;
  const notes = results.filter((r) => r.notes?.length);
  const out = [fromPc ? `# PC check of PBE competition dates, ${today}` : `# PBE competition date check, ${today}`, ""];
  if (!changed.length && !fresh.length && !errorsToReport.length) {
    out.push(`No changes on the ${results.length} source pages.`);
    return { text: out.join("\n") + "\n", needsReview: false };
  }
  out.push(
    `${changed.length} page(s) changed, ${fresh.length} checked for the first time, ${errors.length} could not be read, out of ${results.length}.`,
    "",
    "Lines marked [pdf ...], [image ...] or [calendar ...] come from a calendar PDF, picture or calendar that the page links to. Pictures, and PDFs that are pictures, are read with OCR, so check those lines against the file itself.",
    "",
    fromPc
      ? "GitHub's weekly check could not read these pages, so a PC checked them instead. To change the dates page, update `data/competitions.json` in the open competition-check pull request (or a new one) and merge it. Nothing changes on the site until then."
      : "Before merging, update `data/competitions.json` on this branch to match what the pages now say, and set `checked` to today. Merging puts the dates page live.",
    ""
  );
  for (const r of changed) {
    out.push(`## Changed: ${r.url}`, "");
    if (r.added.length) out.push("New lines:", "", ...r.added.map(quote), "");
    if (r.removed.length) out.push("Lines that are gone:", "", ...r.removed.map(quote), "");
  }
  for (const r of fresh) {
    out.push(`## First check: ${r.url}`, "");
    out.push(...(r.lines.length ? r.lines.slice(0, 60).map(quote) : ["    (no date lines found)"]), "");
  }
  if (errorsToReport.length) {
    out.push(fromPc ? "## The PC could not read these either" : "## Could not read", "");
    for (const r of errorsToReport) out.push(`- ${r.url}: ${r.error}${r.failures > 1 ? ` (${r.failures} checks in a row)` : ""}`);
    out.push("");
  }
  if (notes.length) {
    out.push("## Linked files that could not be read", "");
    for (const r of notes) for (const n of r.notes) out.push(`- ${r.url}: ${n}`);
    out.push("");
  }
  return { text: out.join("\n") + "\n", needsReview: true };
}

/** Which kind of file a download is, from its type header or its first bytes. */
export function kindOf(type, bytes) {
  const head = Buffer.from(bytes.subarray(0, 16)).toString("latin1");
  if (/pdf/i.test(type) || head.startsWith("%PDF-")) return "pdf";
  if (/calendar/i.test(type) || head.startsWith("BEGIN:VCALENDAR")) return "calendar";
  if (/^image\/(jpe?g|png|webp)/i.test(type)) return "image";
  if (/html|text/i.test(type)) return "html";
  return null;
}

async function download(url) {
  try {
    const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, redirect: "follow", signal: AbortSignal.timeout(45000) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_BYTES) return { error: "file too large" };
    const type = res.headers.get("content-type") || "";
    const kind = kindOf(type, bytes);
    if (!kind) return { error: `not a page, PDF, picture or calendar (${type || "unknown type"})` };
    return { kind, bytes };
  } catch (err) {
    return { error: err.name === "TimeoutError" ? "timed out" : String(err.message || err) };
  }
}

const shortUrl = (url) => {
  const u = new URL(url);
  const name = u.pathname.split("/").filter(Boolean).pop() || "";
  return u.hostname.replace(/^www\./, "") + "/" + name;
};

async function linesOf(kind, bytes) {
  if (kind === "pdf") return pbeLines(await pdfLines(bytes));
  if (kind === "calendar") return icsLines(bytes.toString("utf8"));
  if (kind === "image") return pbeLines(await imageLines(bytes));
  return dateLines(htmlToLines(bytes.toString("utf8")));
}

/** Whether lines from a linked file say anything about dates: a month and day, a numeric date, or a
 *  month heading (calendar pictures and PDFs often give only day numbers under one). Forms and
 *  handbooks that only mention PBE have none, so they are left out of the report. */
export const hasDates = (lines) => lines.some((l) => MONTH_DAY.test(l) || NUMERIC_DATE.test(l) || MONTH_HEADING.test(l.replace(/^\[[^\]]*\]\s*/, "")));

/** The lines a linked file gave last time (they carry its [kind name] tag), so a file that fails to
 *  download this once is reported as unreadable rather than as all its lines being gone. */
export const linkedLinesFrom = (previous, name) => (previous?.lines || []).filter((l) => l.startsWith("[") && l.slice(0, l.indexOf("]")).endsWith(` ${name}`));

/** Everything one source holds: its own date lines, plus those of the PDFs and calendars it points to. */
async function collect(url, previous) {
  const got = await download(url);
  if (got.error) return got;
  const notes = [];
  let lines;
  try {
    lines = await linesOf(got.kind, got.bytes);
  } catch (err) {
    return { error: `could not read the ${got.kind}: ${err.message || err}` };
  }
  if (got.kind === "html") {
    for (const linked of linkedSources(got.bytes.toString("utf8"), url)) {
      const more = await download(linked.url);
      if (more.error) {
        notes.push(`${linked.url}: ${more.error}`);
        lines.push(...linkedLinesFrom(previous, shortUrl(linked.url)));
        continue;
      }
      try {
        const tag = `[${more.kind} ${shortUrl(linked.url)}]`;
        const found = await linesOf(more.kind, more.bytes);
        if (hasDates(found)) lines.push(...found.map((l) => `${tag} ${l}`));
      } catch (err) {
        notes.push(`${linked.url}: could not read the ${more.kind} (${err.message || err})`);
        lines.push(...linkedLinesFrom(previous, shortUrl(linked.url)));
      }
    }
  }
  return { lines, notes };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
  const reportPath = opt("--report") || path.join(root, "competition-report.md");
  const statePath = opt("--state") || STATE;
  const fromPc = args.includes("--from-pc");
  const today = new Date().toISOString().slice(0, 10);
  const data = JSON.parse(await fs.readFile(DATA, "utf8"));
  const state = JSON.parse(await fs.readFile(statePath, "utf8").catch(() => '{"pages":{}}'));
  let urls = sourcesFrom(data);
  if (opt("--only-failing")) {
    const github = JSON.parse(await fs.readFile(opt("--only-failing"), "utf8").catch(() => '{"pages":{}}'));
    urls = failingSources(urls, github);
  }
  const results = [];
  // Keep what the state file knows about sources not checked this time
  const pages = fromPc ? { ...(state.pages || {}) } : {};
  for (const url of urls) {
    const r = compare(url, state.pages?.[url], await collect(url, state.pages?.[url]), today);
    pages[url] = r.entry;
    results.push(r);
    console.log(`${r.kind.padEnd(7)} ${url}${r.error ? `  (${r.error})` : ""}`);
  }
  await fs.mkdir(path.dirname(path.resolve(statePath)), { recursive: true });
  await fs.writeFile(statePath, JSON.stringify({ pages }, null, 2) + "\n");
  const { text, needsReview } = urls.length || !fromPc ? report(results, today, { fromPc }) : { text: "Every source was readable on GitHub's last check.\n", needsReview: false };
  await fs.writeFile(reportPath, text);
  if (opt("--status")) await fs.writeFile(opt("--status"), `needs_review=${needsReview}\n`);
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `needs_review=${needsReview}\n`);
  console.log(needsReview ? "Report written: needs review." : "No changes.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
