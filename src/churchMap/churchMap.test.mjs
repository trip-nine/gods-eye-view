import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fromDegrees, toLonLatH } from '../geo/ellipsoid.js';
import { toDegrees, toRadians } from '../geo/vector.js';
import { createChurchAreas } from '../layers/churches/areas.js';
import { COLOR_MODES, colorMode } from '../layers/churches/colors.js';
import {
  circleRing,
  createRegions,
  distanceKm,
  ringTest,
} from '../layers/churches/regions.js';
import { people, percent } from './dom.js';
import { layerNote, LIVE_GROUPS } from './live.js';
import { stepFrame } from './view.js';

const read = (name) =>
  fs.readFileSync(new URL(`../../public/church-map/${name}`, import.meta.url));
const areas = createChurchAreas(
  JSON.parse(read('areas.json')),
  new Uint8Array(read('shapes.bin')),
);
const regions = createRegions(areas);
const key = (name) => regions.search(name)[0].key;

test('a country, its states and the world add up to the same churches', () => {
  const world = regions.total('world');
  const countries = regions.inside('world').rows;
  const sum = (rows) => rows.reduce((all, row) => all + row.churches, 0);
  assert.equal(sum(countries), world.churches);
  const mexico = key('Mexico');
  assert.equal(regions.inside(mexico).rows.length, 32);
  assert.equal(sum(regions.inside(mexico).rows), regions.total(mexico).churches);
});

test('gaps come biggest first', () => {
  const { rows } = regions.inside(key('Mexico'));
  for (let i = 1; i < rows.length; i++)
    assert.ok(rows[i - 1].gap >= rows[i].gap);
});

test('the search puts an exact country or state before areas', () => {
  assert.equal(regions.describe(key('Mexico')).kind, 'country');
  assert.equal(regions.describe(key('Texas')).kind, 'state');
  assert.equal(regions.describe(key('Balleza')).kind, 'area');
  assert.deepEqual(regions.search(''), []);
  assert.equal(regions.describe('c1'), null);
  assert.equal(regions.describe('nonsense'), null);
});

test('levels go from an area up to the world', () => {
  const names = regions.levels(key('Balleza')).map((level) => level.name);
  assert.deepEqual(names, ['Balleza', 'Chihuahua', 'Mexico', 'World']);
});

test('a distance holds the areas whose middle is within it', () => {
  const { index } = regions.describe(key('Balleza'));
  const [lon, lat] = regions.center(index);
  const near = regions.within(lon, lat, 100);
  assert.equal(near.areas, 14);
  assert.ok(regions.within(lon, lat, 250).areas > near.areas);
  for (const [x, y] of circleRing(lon, lat, 100, 12))
    assert.ok(Math.abs(distanceKm(lon, lat, x, y) - 100) < 0.01);
});

test('a shape takes nothing from the far side of the globe', () => {
  const inside = ringTest([
    [-106, 25],
    [-98, 25],
    [-96, 19],
    [-103, 18],
  ]);
  assert.equal(inside(-100, 22), true);
  assert.equal(inside(-110, 22), false);
  // Nagpur, straight through the Earth from the shape.
  assert.equal(inside(79.1, 21.1), false);
  const dateline = ringTest([
    [176, -20],
    [-176, -20],
    [-176, -14],
    [176, -14],
  ]);
  assert.equal(dateline(179, -17), true);
  assert.equal(dateline(-179, -17), true);
  assert.equal(dateline(0, -17), false);
});

test('a frame leaves out far territory and keeps the dateline whole', () => {
  const us = regions.frame(key('United States'));
  assert.ok(us.lon > -105 && us.lon < -88 && us.wideKm < 3500);
  const fiji = regions.frame(key('Fiji'));
  assert.ok(Math.abs(fiji.lon) > 175 && fiji.wideKm < 600);
  assert.equal(regions.frame('world'), null);
});

test('countries without an updated list are marked', () => {
  assert.equal(regions.describe(key('Spain')).older, true);
  assert.equal(regions.describe(key('Mexico')).older, false);
});

test('every color mode has a band for every area', () => {
  for (const { bands, bandAt } of Object.values(COLOR_MODES))
    for (let i = 0; i < areas.count; i += 97)
      assert.ok(bands[bandAt(areas, i)], `area ${i}`);
  assert.equal(colorMode('toString'), 'progress');
  assert.equal(colorMode('needed'), 'needed');
});

const frame = {
  target: fromDegrees(-97, 31, 100),
  range: 10_000,
  heading: 0,
  pitch: toRadians(-60),
};
test('tilting stops at the horizon and straight down', () => {
  assert.equal(
    Math.round(toDegrees(stepFrame(frame, 'tiltUp', 60).pitch)),
    -6,
  );
  assert.ok(toDegrees(stepFrame(frame, 'tiltDown', 60).pitch) < -89);
  assert.equal(stepFrame(frame, 'tiltUp', 1).range, frame.range);
});
test('panning follows the way the map is turned', () => {
  const north = toLonLatH(stepFrame(frame, 'north', 1).target);
  assert.ok(north.lat > 31 && Math.abs(north.lon + 97) < 1e-6);
  const turned = { ...frame, heading: toRadians(90) };
  const east = toLonLatH(stepFrame(turned, 'north', 1).target);
  assert.ok(east.lon > -97 && Math.abs(east.lat - 31) < 1e-3);
});
test('zooming stays within reach of the ground and the globe', () => {
  assert.equal(stepFrame(frame, 'zoomIn', 60).range, 120);
  assert.equal(stepFrame(frame, 'zoomOut', 60).range, 24e6);
});

test('counts read as people say them', () => {
  assert.equal(people(16500), '16,500');
  assert.equal(people(237000), '237,000');
  assert.equal(people(123969500), '124 million');
  assert.equal(people(7286318300), '7.3 billion');
  assert.equal(percent(0, 10), '0%');
  assert.equal(percent(1, 1000), 'Under 1%');
  assert.equal(percent(999, 1000), '99%');
});

test('a live layer says what it needs, and planes are not offered', () => {
  assert.equal(
    layerNote({
      requiresKeyId: 'firms',
      stats: { keyRequired: true },
    }),
    'Needs a free NASA FIRMS key',
  );
  assert.equal(layerNote({ enabled: false, stats: { count: 9 } }), '');
  assert.equal(
    layerNote({ id: 'cctv', enabled: true, stats: { count: 7350 } }),
    '7,350 on the map',
  );
  assert.equal(layerNote({ id: 'wind', enabled: true, stats: { count: 5 } }), 'On');
  const ids = LIVE_GROUPS.flatMap(({ layers }) => layers.map(([id]) => id));
  for (const id of ['flights', 'military', 'satellites', 'ais-live-vessels'])
    assert.ok(!ids.includes(id));
});
