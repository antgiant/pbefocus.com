#!/usr/bin/env node
// Builds data/map-north-america.json: the land, country borders and state and province borders that
// the PBE competition dates map (dates.html) draws its dots on, so the page needs no map service. It
// also holds each state's and province's own shape (`regions`), which the page shades when a test's
// exact place isn't known yet.
// Run once (the borders don't change):  npm install && node scripts/build-dates-map.mjs
// (it also downloads Natural Earth's province shapes, at a fixed version, from GitHub)
//
// Shapes: US states from us-atlas (US Census Bureau data), countries from world-atlas, and Canadian
// provinces from Natural Earth's admin-1 file (Natural Earth is public domain; the atlases are ISC
// licensed). Projected with shared/dates/projection.js, so the page's dots land in the right places.
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { feature, mesh } from "topojson-client";
import { project, WIDTH, HEIGHT } from "../shared/dates/projection.js";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const world = require("world-atlas/countries-50m.json");
const us = require("us-atlas/states-10m.json");

const PAD = 40; // keep shapes a little past the edges so nothing ends in a visible cut
const MIN_STEP = 1.2; // drop points closer than this (map units) to the last one kept

const PROVINCES_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_admin_1_states_provinces.geojson";
const PROVINCES = ["AB", "BC", "MB", "NB", "NL", "NS", "ON", "PE", "QC", "SK"];
// US Census (FIPS) state numbers to postal codes, for us-atlas
const FIPS = { "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", 10: "DE", 11: "DC", 12: "FL", 13: "GA", 15: "HI", 16: "ID", 17: "IL", 18: "IN", 19: "IA", 20: "KS", 21: "KY", 22: "LA", 23: "ME", 24: "MD", 25: "MA", 26: "MI", 27: "MN", 28: "MS", 29: "MO", 30: "MT", 31: "NE", 32: "NV", 33: "NH", 34: "NJ", 35: "NM", 36: "NY", 37: "NC", 38: "ND", 39: "OH", 40: "OK", 41: "OR", 42: "PA", 44: "RI", 45: "SC", 46: "SD", 47: "TN", 48: "TX", 49: "UT", 50: "VT", 51: "VA", 53: "WA", 54: "WV", 55: "WI", 56: "WY" };

const inside = ([x, y]) => x > -PAD && x < WIDTH + PAD && y > -PAD && y < HEIGHT + PAD;
// Points far off the map are pulled onto its padded edge, so northern Canada costs no space
const clamp = ([x, y]) => [Math.max(-PAD, Math.min(WIDTH + PAD, x)), Math.max(-PAD, Math.min(HEIGHT + PAD, y))];

function line(coords, close, step = MIN_STEP, digits = 1) {
  const pts = [];
  for (const [lon, lat] of coords) {
    const p = close ? clamp(project(lon, lat)) : project(lon, lat);
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= step) pts.push(p);
  }
  if (pts.length < (close ? 3 : 2) || !pts.some(inside)) return "";
  return "M" + pts.map(([x, y]) => `${x.toFixed(digits)},${y.toFixed(digits)}`).join("L") + (close ? "Z" : "");
}

const polysOf = (geometry) => (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : []);

function polygons(geometry, step, digits) {
  return polysOf(geometry)
    .flatMap((rings) => rings.map((ring) => line(ring, true, step, digits)))
    .join("");
}

// Where to put a shape's pop-up: the middle (centroid) of its largest piece on the map
function labelPoint(geometry) {
  let best = null;
  for (const rings of polysOf(geometry)) {
    const pts = rings[0].map(([lon, lat]) => clamp(project(lon, lat)));
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const f = x0 * y1 - x1 * y0;
      a += f;
      cx += (x0 + x1) * f;
      cy += (y0 + y1) * f;
    }
    if (a && (!best || Math.abs(a) > Math.abs(best.a))) best = { a, x: cx / (3 * a), y: cy / (3 * a) };
  }
  // Kept on the visible map, for shapes (like Newfoundland) whose middle is past its edge
  return best && inside([best.x, best.y]) ? [Math.round(Math.max(10, Math.min(WIDTH - 10, best.x))), Math.round(Math.max(10, Math.min(HEIGHT - 10, best.y)))] : null;
}

function lines(geometry) {
  const parts = geometry.type === "LineString" ? [geometry.coordinates] : geometry.coordinates;
  return parts.map((c) => line(c, false)).join("");
}

// Canada, Mexico and the United States (ISO 3166 numeric ids)
const countries = feature(world, world.objects.countries).features.filter((f) => ["124", "484", "840"].includes(String(f.id)));
const land = countries.map((f) => polygons(f.geometry)).join("");
const borders = lines(mesh(world, world.objects.countries, (a, b) => a !== b && [a, b].every((f) => ["124", "484", "840"].includes(String(f.id)))));
const states = lines(mesh(us, us.objects.states, (a, b) => a !== b));

// Each state's and province's own shape, for shading
const regions = {};
function addRegion(code, name, geometry) {
  const at = labelPoint(geometry);
  const d = polygons(geometry, 2.5, 0); // coarser: the page clips shading to the land's own outline
  if (at && d) regions[code] = { name, x: at[0], y: at[1], d };
}
for (const f of feature(us, us.objects.states).features) {
  const code = FIPS[String(f.id).padStart(2, "0")] || FIPS[Number(f.id)];
  if (code) addRegion(code, f.properties.name, f.geometry);
}
const res = await fetch(PROVINCES_URL);
if (!res.ok) throw new Error(`Natural Earth provinces: HTTP ${res.status}`);
const provinces = (await res.json()).features.filter((f) => f.properties.adm0_a3 === "CAN" && PROVINCES.includes(f.properties.postal));
for (const f of provinces) addRegion(f.properties.postal, f.properties.name, f.geometry);
// Province borders: each province's outline (the coast parts sit under the land's own outline)
const provinceLines = provinces.map((f) => polygons(f.geometry)).join("");

const out = {
  about: "Generated by scripts/build-dates-map.mjs from us-atlas and world-atlas (Natural Earth). Do not edit by hand.",
  width: WIDTH,
  height: HEIGHT,
  land,
  borders,
  states: states + provinceLines,
  regions,
};
const target = path.join(root, "data", "map-north-america.json");
await fs.writeFile(target, JSON.stringify(out) + "\n");
console.log(`wrote ${target} (${Math.round((await fs.stat(target)).size / 1024)} KB, ${WIDTH}x${HEIGHT})`);
