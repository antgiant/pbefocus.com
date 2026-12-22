// The map projection for the PBE competition dates map (dates.html), with no dependencies, so the
// page places its dots the same way scripts/build-dates-map.mjs drew the land it sits on.
//
// Albers equal-area conic, the usual projection for the United States (standard parallels 29.5°N and
// 45.5°N, centered on 96°W), scaled so the area below fills a 1000-unit-wide picture.
const RAD = Math.PI / 180;
const PHI1 = 29.5 * RAD;
const PHI2 = 45.5 * RAD;
const PHI0 = 37.5 * RAD;
const LAMBDA0 = -96 * RAD;
const N = (Math.sin(PHI1) + Math.sin(PHI2)) / 2;
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(PHI0)) / N;

function raw(lon, lat) {
  const rho = Math.sqrt(C - 2 * N * Math.sin(lat * RAD)) / N;
  const theta = N * (lon * RAD - LAMBDA0);
  return [rho * Math.sin(theta), -(RHO0 - rho * Math.cos(theta))];
}

// The part of North America the map shows: the lower 48 states and southern Canada
export const BOUNDS = { west: -125.5, east: -65, south: 24, north: 52.5 };

// Fit BOUNDS (sampled along its edges, since a conic bends them) into a 1000-wide picture
const edge = [];
for (let i = 0; i <= 40; i++) {
  const lon = BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * i) / 40;
  const lat = BOUNDS.south + ((BOUNDS.north - BOUNDS.south) * i) / 40;
  edge.push(raw(lon, BOUNDS.south), raw(lon, BOUNDS.north), raw(BOUNDS.west, lat), raw(BOUNDS.east, lat));
}
const minX = Math.min(...edge.map((p) => p[0]));
const maxX = Math.max(...edge.map((p) => p[0]));
const minY = Math.min(...edge.map((p) => p[1]));
const maxY = Math.max(...edge.map((p) => p[1]));
const SCALE = 1000 / (maxX - minX);

export const WIDTH = 1000;
export const HEIGHT = Math.round((maxY - minY) * SCALE);

/** [longitude, latitude] in degrees to [x, y] on the map picture (0..WIDTH, 0..HEIGHT). */
export function project(lon, lat) {
  const [x, y] = raw(lon, lat);
  return [(x - minX) * SCALE, (y - minY) * SCALE];
}

/** Whether a place falls on the map. */
export function onMap(lon, lat) {
  const [x, y] = project(lon, lat);
  return x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT;
}
