#!/usr/bin/env node
// Weekly check of the pages that data/competitions.json gets its PBE competition dates from.
// It reads each source page, keeps the lines that look like dates (a month and a day), and compares
// them with the lines it saw last time (data/competition-sources-state.json). It never edits the
// dates themselves: it writes a report of what changed so a person can update data/competitions.json
// before anything goes live.
//
//   node scripts/check-competition-sources.mjs                 check every source, update the state file,
//                                                              write the report to competition-report.md
//   node scripts/check-competition-sources.mjs --report FILE   write the report somewhere else
//
// Exit code is 0 whether or not anything changed; the workflow decides from the report what to do.
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.join(root, "data", "competitions.json");
const STATE = path.join(root, "data", "competition-sources-state.json");
const USER_AGENT = "pbefocus.com competition date checker (+https://pbefocus.com/dates.html)";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', hellip: "..." };

/** Page HTML to plain text lines, one per block (paragraph, list item, table cell, heading). */
export function htmlToLines(html) {
  const text = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(p|div|li|ul|ol|tr|td|th|table|section|article|header|footer|h[1-6]|dt|dd|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const MONTH_DAY = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\.?\s+\d{1,2}\b/i;
const NUMERIC_DATE = /\b\d{1,2}\/\d{1,2}\/(20)?2\d\b/;

/** The lines that look like dates, with long lines cut down, duplicates dropped, order kept. */
export function dateLines(lines) {
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    if (!MONTH_DAY.test(line) && !NUMERIC_DATE.test(line)) continue;
    const short = line.length > 240 ? line.slice(0, 237) + "..." : line;
    if (seen.has(short)) continue;
    seen.add(short);
    out.push(short);
  }
  return out;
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

/** Lines in `after` that were not in `before`, and the other way round. */
export function lineDiff(before, after) {
  const a = new Set(before);
  const b = new Set(after);
  return { added: after.filter((l) => !a.has(l)), removed: before.filter((l) => !b.has(l)) };
}

/** Compare one check against the last state; returns the new state entry and what to report. */
export function compare(url, previous, result, today) {
  if (result.error) {
    const failures = (previous?.failures || 0) + 1;
    return { entry: { ...(previous || {}), failures, lastError: result.error }, kind: "error", url, error: result.error, failures };
  }
  const lines = dateLines(htmlToLines(result.html));
  const hash = hashLines(lines);
  const entry = { hash, checked: today, failures: 0, lines };
  if (!previous || !previous.hash) return { entry, kind: "new", url, lines };
  if (previous.hash === hash) return { entry: { ...entry, changed: previous.changed }, kind: "same", url };
  return { entry: { ...entry, changed: today }, kind: "changed", url, ...lineDiff(previous.lines || [], lines) };
}

const quote = (line) => "    " + line.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;"));

/** The Markdown report for the pull request (or issue) the workflow opens. */
export function report(results, today) {
  const changed = results.filter((r) => r.kind === "changed");
  const fresh = results.filter((r) => r.kind === "new");
  const errors = results.filter((r) => r.kind === "error");
  const out = [`# PBE competition date check, ${today}`, ""];
  if (!changed.length && !fresh.length && !errors.length) {
    out.push(`No changes on the ${results.length} source pages.`);
    return { text: out.join("\n") + "\n", needsReview: false };
  }
  out.push(
    `${changed.length} page(s) changed, ${fresh.length} checked for the first time, ${errors.length} could not be read, out of ${results.length}.`,
    "",
    "Before merging, update `data/competitions.json` on this branch to match what the pages now say, and set `checked` to today. Merging puts the dates page live.",
    ""
  );
  for (const r of changed) {
    out.push(`## Changed: ${r.url}`, "");
    if (r.added.length) out.push("New date lines:", "", ...r.added.map(quote), "");
    if (r.removed.length) out.push("Lines that are gone:", "", ...r.removed.map(quote), "");
  }
  for (const r of fresh) {
    out.push(`## First check: ${r.url}`, "");
    out.push(...(r.lines.length ? r.lines.slice(0, 40).map(quote) : ["    (no date lines found)"]), "");
  }
  if (errors.length) {
    out.push("## Could not read", "");
    for (const r of errors) out.push(`- ${r.url}: ${r.error}${r.failures > 1 ? ` (${r.failures} checks in a row)` : ""}`);
    out.push("");
  }
  return { text: out.join("\n") + "\n", needsReview: true };
}

async function fetchPage(url) {
  try {
    const res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(30000) });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const type = res.headers.get("content-type") || "";
    if (!/html|text/i.test(type)) return { error: `not a web page (${type || "unknown type"})` };
    return { html: await res.text() };
  } catch (err) {
    return { error: err.name === "TimeoutError" ? "timed out" : String(err.message || err) };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const reportPath = args.includes("--report") ? args[args.indexOf("--report") + 1] : path.join(root, "competition-report.md");
  const today = new Date().toISOString().slice(0, 10);
  const data = JSON.parse(await fs.readFile(DATA, "utf8"));
  const state = JSON.parse(await fs.readFile(STATE, "utf8").catch(() => '{"pages":{}}'));
  const results = [];
  const pages = {};
  for (const url of sourcesFrom(data)) {
    const result = await fetchPage(url);
    const r = compare(url, state.pages?.[url], result, today);
    pages[url] = r.entry;
    results.push(r);
    console.log(`${r.kind.padEnd(7)} ${url}${r.error ? `  (${r.error})` : ""}`);
  }
  await fs.writeFile(STATE, JSON.stringify({ pages }, null, 2) + "\n");
  const { text, needsReview } = report(results, today);
  await fs.writeFile(reportPath, text);
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `needs_review=${needsReview}\n`);
  console.log(needsReview ? "Report written: needs review." : "No changes.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
