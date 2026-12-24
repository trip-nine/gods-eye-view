import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bandOf, churchesNeeded, createChurchAreas } from './areas.js';
import { decodeShapes, encodeShapes } from './shapes.js';
import { createChurchesSource } from './source.js';
import { createChurchesLayer } from './index.js';
import { createSession, parseCoordinates } from '../../churchAdmin/session.js';

const square = (x, y, s = 1) => [
  [x, y],
  [x + s, y],
  [x + s, y + s],
  [x, y + s],
  [x, y],
];
// Two areas in one state, the first with a hole; a third in another country.
const shapes = () =>
  encodeShapes([
    [[square(0, 0, 4), square(1, 1)]],
    [[square(4, 0, 4)]],
    [[square(-20.5, -10.25, 4)]],
  ]);
const table = () => ({
  version: 1,
  peoplePerChurch: 1000,
  countries: [
    [100000001, 'México', 'MX'],
    [100000009, 'Chad', 'TD'],
  ],
  states: [
    [100000002, 'Chihuahua', 0],
    [100000009, '', 1],
  ],
  ids: [100000003, 1, 6],
  names: ['Balleza', 'Batopilas', 'Borkou'],
  state: [0, 0, 1],
  population: [16500, 2000, 0],
  reported: [6, 2, 5],
});
const make = () => createChurchAreas(table(), shapes());

test('shapes survive packing, holes and negatives included', () => {
  const [a, , c] = decodeShapes(shapes());
  assert.equal(a.polygons[0].length, 2);
  assert.deepEqual(
    [c.west, c.south, c.east, c.north],
    [-20.5, -10.25, -16.5, -6.25],
  );
  assert.throws(() => decodeShapes(shapes().slice(0, -2)), /Truncated/);
});

test('a place finds its area, and a hole is outside', () => {
  const areas = make();
  assert.equal(areas.at(0.5, 0.5), 0);
  assert.equal(areas.at(1.5, 1.5), -1);
  assert.equal(areas.at(5, 1), 1);
  assert.equal(areas.at(50, 50), -1);
});

test('progress adds up from the area to the world', () => {
  const areas = make();
  assert.deepEqual(areas.progressAt(0), [
    { label: 'Balleza', population: 16500, needed: 17, churches: 6 },
    { label: 'Chihuahua', population: 18500, needed: 19, churches: 8 },
    { label: 'México', population: 18500, needed: 19, churches: 8 },
    { label: 'World', population: 18500, needed: 19, churches: 13 },
  ]);
  assert.deepEqual(
    areas.progressAt(2).map((level) => level.label),
    ['Borkou', 'Chad', 'World'],
  );
  assert.equal(areas.nameAt(2), 'Borkou, Chad');
});

test('goals round up and bands change at their edges', () => {
  assert.equal(churchesNeeded(0, 1000), 1);
  assert.equal(churchesNeeded(1001, 1000), 2);
  assert.deepEqual(
    [0, 9, 10, 25, 50, 75, 99, 100, 500].map((n) => bandOf(n, 100)),
    [0, 1, 2, 3, 4, 5, 5, 6, 6],
  );
});

test('additions apply once, replace each other and never go below zero', () => {
  const areas = make();
  assert.equal(areas.setAdded(new Map([[100000003, 3]])), true);
  assert.equal(areas.churches[0], 9);
  assert.equal(areas.setAdded(new Map([[100000003, 3]])), false);
  assert.equal(areas.setAdded(new Map([[100000010, -50]])), true);
  assert.deepEqual([...areas.churches], [6, 2, 0]);
});

test('search ignores accents and needs every word', () => {
  const areas = make();
  assert.deepEqual(areas.search('mexico'), [0, 1]);
  assert.deepEqual(areas.search('batopilas mexico'), [1]);
  assert.deepEqual(areas.search('nowhere'), []);
});

const answers = (added) => async (url) => {
  if (url.endsWith('areas.json')) return Response.json(table());
  if (url.endsWith('shapes.bin')) return new Response(shapes());
  if (url.endsWith('config.json'))
    return Response.json({ url: 'https://db', publishableKey: 'k' });
  return added(url);
};

test('the map still shows when recent additions cannot be read', async () => {
  let up = false;
  const source = createChurchesSource({
    fetchImpl: answers(() =>
      up
        ? Response.json([{ area_id: 100000003, added: 1 }])
        : new Response('', { status: 503 }),
    ),
  });
  const first = await source.getSnapshot();
  assert.deepEqual(
    [first.live, first.changed, first.areas.churches[0]],
    [false, true, 6],
  );
  up = true;
  const next = await source.getSnapshot();
  assert.deepEqual(
    [next.live, next.changed, next.areas.churches[0]],
    [true, true, 7],
  );
  assert.equal((await source.getSnapshot()).changed, false);
});

test('more than one page of additions is read', async () => {
  const offsets = [];
  const source = createChurchesSource({
    fetchImpl: answers((url) => {
      const from = Number(new URL(url).searchParams.get('offset'));
      offsets.push(from);
      return Response.json(
        from === 0
          ? Array.from({ length: 1000 }, (_, i) => ({ area_id: i, added: 1 }))
          : [{ area_id: 100000004, added: 5 }],
      );
    }),
  });
  assert.equal((await source.getSnapshot()).areas.churches[1], 7);
  assert.deepEqual(offsets, [0, 1000]);
});

test('the layer repaints on change and closes its panel when turned off', async () => {
  const calls = [];
  const areas = make();
  let changed = true;
  const layer = createChurchesLayer({
    source: { getSnapshot: async () => ({ areas, changed, live: true }) },
    rendering: {
      init() {},
      paint: () => calls.push('paint'),
      select: (shape) => calls.push(shape ? 'outline' : 'clear'),
      setShown: (on) => calls.push(on),
      destroy() {},
    },
    input: () => null,
  });
  layer.init({});
  layer.enable();
  assert.equal(await layer.update(), true);
  changed = false;
  await layer.update();
  layer.disable();
  assert.deepEqual(calls, [true, 'paint', false]);
  assert.equal(await layer.update(), false);
});

test('coordinates are read latitude first and checked', () => {
  assert.deepEqual(parseCoordinates('26.73, -106.62'), {
    lat: 26.73,
    lng: -106.62,
  });
  assert.equal(parseCoordinates('-106.62, 26.73'), null);
  assert.equal(parseCoordinates('Waco'), null);
});

test('an expired sign-in is renewed, and a refused one signs out', async () => {
  const kept = new Map();
  const storage = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => kept.set(k, v),
    removeItem: (k) => kept.delete(k),
  };
  let refuse = false;
  const tokens = [];
  const session = createSession({
    url: 'https://db',
    publishableKey: 'k',
    storage,
    now: () => 0,
    fetchImpl: async (url, { headers }) => {
      if (url.includes('refresh_token'))
        return refuse
          ? Response.json({ msg: 'Invalid' }, { status: 400 })
          : Response.json({
              access_token: 'new',
              refresh_token: 'r2',
              expires_in: 30,
            });
      tokens.push(headers.Authorization);
      return Response.json(true);
    },
  });
  assert.equal(session.acceptLink('#area=1'), false);
  assert.equal(
    session.acceptLink('#access_token=old&refresh_token=r&expires_in=10'),
    true,
  );
  await session.isAdmin();
  assert.deepEqual(tokens, ['Bearer new']);
  refuse = true;
  await assert.rejects(session.isAdmin(), /Invalid/);
  assert.equal(session.signedIn(), false);
});

test('the published map is whole', () => {
  const dir = new URL('../../../public/church-map/', import.meta.url);
  const areas = createChurchAreas(
    JSON.parse(fs.readFileSync(new URL('areas.json', dir))),
    new Uint8Array(fs.readFileSync(new URL('shapes.bin', dir))),
  );
  assert.equal(
    areas.nameAt(areas.at(-106.623, 26.7329)),
    'Balleza, Chihuahua, Mexico',
  );
  assert.ok(areas.count > 44_000);
});
