// Packs the church map's areas into two small static files.
//
//   node scripts/churches/build-areas.mjs <dir>
//
// <dir> holds the inputs: grid.json (the live map's grid_data answer),
// hier.json (Location Grid name/hierarchy per id), 1..45.geojson (the
// Location Grid "saturation" shapes) and counts.json (churches per area id,
// from the cleaned sheets). A country in OLDER_COUNTS has no cleaned sheet, so
// it keeps the counts of the live map. population.json is people per area id,
// from population.py beside this script. Output, in public/church-map/:
//
//   areas.json  names, hierarchy, population and reported churches per area
//   shapes.bin  every area's polygons, in areas.json order, as zigzag-varint
//               deltas at 1e-4 degree (about 11 m)
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { encodeShapes } from '../../src/layers/churches/shapes.js';

const dir = process.argv[2];
if (!dir) throw new Error('usage: build-areas.mjs <input dir>');
const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name)));
const number = (value) => Number(String(value).replace(/,/g, '')) || 0;

const grid = read('grid.json').data;
const hier = read('hier.json');
const shapes = new Map();
for (let i = 1; i <= 45; i++)
  for (const f of read(`${i}.geojson`).features)
    if (f.geometry)
      shapes.set(
        String(f.id),
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates]
          : f.geometry.coordinates,
      );

const counts = read('counts.json');
const population = read('population.json');
/** Countries with no sheet to clean yet, by ISO code. */
const OLDER_COUNTS = new Set(
  'ES UA RO SE MY SK RS CH NP SI MN AE KW LA OM XK PN'.split(' '),
);

const ids = Object.keys(grid).sort((a, b) => a - b);
const countries = [];
const states = [];
const countryAt = new Map();
const stateAt = new Map();
const table = { ids: [], names: [], state: [], population: [], reported: [] };
const polygons = [];
let last = 0;
for (const id of ids) {
  const h = hier[id];
  if (!h) throw new Error(`no hierarchy for ${id}`);
  if (!countryAt.has(h.a0)) {
    countryAt.set(h.a0, countries.length);
    countries.push([Number(h.a0), h.n0 || h.n, h.c || '']);
  }
  // A country with no level 1 is its own state, with no name.
  const stateId = h.a1 ?? h.a0;
  if (!stateAt.has(stateId)) {
    stateAt.set(stateId, states.length);
    states.push([Number(stateId), h.a1 ? h.n1 || '' : '', countryAt.get(h.a0)]);
  }
  table.ids.push(Number(id) - last);
  last = Number(id);
  table.names.push(h.n);
  table.state.push(stateAt.get(stateId));
  table.population.push(population[id]);
  table.reported.push(
    OLDER_COUNTS.has(h.c) || h.n0 === 'Kosovo'
      ? number(grid[id].reported)
      : (counts[id] ?? 0),
  );
  polygons.push(shapes.get(id) ?? []);
}
const out = path.resolve('public/church-map');
fs.mkdirSync(out, { recursive: true });
const areas = JSON.stringify({
  version: 1,
  peoplePerChurch: 1000,
  snapshot: process.argv[3] || new Date().toISOString().slice(0, 10),
  olderCounts: countries.flatMap((c, i) =>
    OLDER_COUNTS.has(c[2]) || c[1] === 'Kosovo' ? [i] : [],
  ),
  countries,
  states,
  ...table,
});
const bin = encodeShapes(polygons);
fs.writeFileSync(path.join(out, 'areas.json'), areas);
fs.writeFileSync(path.join(out, 'shapes.bin'), bin);
const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(
  `${ids.length} areas, ${states.length} states, ${countries.length} countries`,
);
console.log(`areas.json ${kb(areas.length)}, gz ${kb(gzipSync(areas).length)}`);
console.log(`shapes.bin ${kb(bin.length)}, gz ${kb(gzipSync(bin).length)}`);
