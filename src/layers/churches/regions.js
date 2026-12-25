/**
 * Places on the church map at every size (the world, a country, a state, an
 * area) and what is inside a distance or a drawn shape. Pure; no DOM.
 *
 * A region key is `world`, or a letter and a Location Grid id: `c…` country,
 * `s…` state, `a…` area. Keys go in links, so they do not change.
 */
import { churchesNeeded } from './areas.js';

const EARTH_KM = 6371.0088;
const rad = (deg) => (deg * Math.PI) / 180;
const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Great-circle distance, km. */
export function distanceKm(lon1, lat1, lon2, lat2) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) *
      Math.cos(rad(lat2)) *
      Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The point `km` away at a bearing (degrees from north). */
export function pointAt(lon, lat, bearing, km) {
  const d = km / EARTH_KM;
  const y = Math.asin(
    Math.sin(rad(lat)) * Math.cos(d) +
      Math.cos(rad(lat)) * Math.sin(d) * Math.cos(rad(bearing)),
  );
  const x =
    rad(lon) +
    Math.atan2(
      Math.sin(rad(bearing)) * Math.sin(d) * Math.cos(rad(lat)),
      Math.cos(d) - Math.sin(rad(lat)) * Math.sin(y),
    );
  return [wrap((x * 180) / Math.PI), (y * 180) / Math.PI];
}

/** A circle as a ring of [lon, lat]. */
export const circleRing = (lon, lat, km, points = 96) =>
  Array.from({ length: points }, (_, i) =>
    pointAt(lon, lat, (i * 360) / points, km),
  );

/**
 * A test of whether a point is inside a ring of [lon, lat]. The ring is laid
 * out around its first corner, so one across the dateline stays whole and
 * nothing on the far side of the globe is taken for its inside.
 */
export function ringTest(ring) {
  const [[first]] = ring;
  const xs = ring.map(([lon]) => first + wrap(lon - first));
  const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
  return (lon, lat) => {
    const x = middle + wrap(lon - middle);
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const yi = ring[i][1];
      const yj = ring[j][1];
      if (yi > lat === yj > lat) continue;
      if (x < xs[i] + ((xs[j] - xs[i]) * (lat - yi)) / (yj - yi))
        inside = !inside;
    }
    return inside;
  };
}

/** The middle of an area's largest polygon, or of its box when it has none. */
function centerOf(shape) {
  let best = null;
  for (const [ring] of shape.polygons) {
    if (!ring || ring.length < 6) continue;
    let area = 0;
    let x = 0;
    let y = 0;
    const [ox, oy] = ring;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = ring[j] - ox;
      const ay = ring[j + 1] - oy;
      const bx = ring[i] - ox;
      const by = ring[i + 1] - oy;
      const c = ax * by - bx * ay;
      area += c;
      x += (ax + bx) * c;
      y += (ay + by) * c;
    }
    if (!best || Math.abs(area) > Math.abs(best.area))
      best = { area, lon: ox + x / (3 * area), lat: oy + y / (3 * area) };
  }
  if (best && Number.isFinite(best.lon) && Number.isFinite(best.lat))
    return [best.lon, best.lat];
  return [(shape.west + shape.east) / 2, (shape.south + shape.north) / 2];
}

const fold = (text) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** @param {object} areas from createChurchAreas */
export function createRegions(areas) {
  const { table, count, ids, shapes, churches, needed, population } = areas;
  const { countries, states, state } = table;
  const older = new Set(table.olderCounts ?? []);
  const centers = [];
  const hasShape = [];
  for (let i = 0; i < count; i++) {
    hasShape.push(shapes[i].polygons.length > 0);
    centers.push(hasShape[i] ? centerOf(shapes[i]) : null);
  }
  const countryOf = (i) => states[state[i]][2];
  const stateAt = new Map(states.map(([id], k) => [id, k]));
  const countryAt = new Map(countries.map(([id], k) => [id, k]));
  const goal = (people) => churchesNeeded(people, areas.peoplePerChurch);

  function members(key) {
    if (key === 'world') return Array.from({ length: count }, (_, i) => i);
    const id = Number(String(key).slice(1));
    const out = [];
    if (key[0] === 'a') {
      const i = areas.indexOf(id);
      return i < 0 ? out : [i];
    }
    if (key[0] === 's') {
      const k = stateAt.get(id);
      if (k !== undefined)
        for (let i = 0; i < count; i++) if (state[i] === k) out.push(i);
    }
    if (key[0] === 'c') {
      const k = countryAt.get(id);
      if (k !== undefined)
        for (let i = 0; i < count; i++) if (countryOf(i) === k) out.push(i);
    }
    return out;
  }

  function total(list) {
    const sum = { churches: 0, population: 0 };
    for (const i of list) {
      sum.churches += churches[i];
      sum.population += population[i];
    }
    sum.needed = goal(sum.population);
    sum.gap = Math.max(0, sum.needed - sum.churches);
    return sum;
  }

  /** Groups of a list by an index, as rows with their own totals. */
  function groups(list, at, row) {
    const found = new Map();
    for (const i of list) {
      const k = at(i);
      if (!found.has(k)) found.set(k, []);
      found.get(k).push(i);
    }
    return [...found].map(([k, inside]) => ({ ...row(k), ...total(inside) }));
  }
  const byGap = (rows) =>
    rows.sort((a, b) => b.gap - a.gap || b.population - a.population);
  const areaRow = (i) => ({
    key: `a${ids[i]}`,
    name: table.names[i],
    churches: churches[i],
    population: population[i],
    needed: needed[i],
    gap: Math.max(0, needed[i] - churches[i]),
  });

  /** A region's name and place in the world, or null for an unknown key. */
  function describe(key) {
    if (key === 'world')
      return { key, kind: 'world', name: 'World', within: '', parent: null };
    const id = Number(String(key ?? '').slice(1));
    if (key?.[0] === 'c' && countryAt.has(id)) {
      const k = countryAt.get(id);
      return {
        key,
        kind: 'country',
        name: countries[k][1],
        within: '',
        parent: 'world',
        older: older.has(k),
      };
    }
    if (key?.[0] === 's' && stateAt.has(id)) {
      const [, name, k] = states[stateAt.get(id)];
      return {
        key,
        kind: 'state',
        name: name || countries[k][1],
        within: countries[k][1],
        parent: `c${countries[k][0]}`,
        older: older.has(k),
      };
    }
    const i = key?.[0] === 'a' ? areas.indexOf(id) : -1;
    if (i < 0) return null;
    const [, stateName, k] = states[state[i]];
    const country = countries[k];
    return {
      key,
      kind: 'area',
      index: i,
      name: table.names[i],
      within: [stateName, country[1]]
        .filter((part, at, all) => part && part !== all[at - 1])
        .filter((part) => part !== table.names[i])
        .join(', '),
      parent: `c${country[0]}`,
      older: older.has(k),
    };
  }

  /**
   * What a region holds, biggest gap first: a country's states (or its areas
   * when it has one state or none), a state's areas, the world's countries.
   */
  function inside(key) {
    const list = members(key);
    if (key === 'world')
      return {
        kind: 'countries',
        rows: byGap(
          groups(list, countryOf, (k) => ({
            key: `c${countries[k][0]}`,
            name: countries[k][1],
          })),
        ),
      };
    if (key[0] === 'c') {
      const rows = groups(
        list,
        (i) => state[i],
        (k) => ({ key: `s${states[k][0]}`, name: states[k][1] }),
      );
      if (rows.length > 1) return { kind: 'states', rows: byGap(rows) };
    }
    if (key[0] === 'a') return { kind: 'areas', rows: [] };
    return { kind: 'areas', rows: byGap(list.map(areaRow)) };
  }

  /** Progress from a place up to the world, smallest first. */
  function levels(key) {
    const place = describe(key);
    if (!place) return [];
    const keys = [key];
    if (place.kind === 'area') {
      const [stateId, stateName, k] = states[state[place.index]];
      if (stateName && stateName !== place.name) keys.push(`s${stateId}`);
      if (countries[k][1] !== place.name) keys.push(`c${countries[k][0]}`);
    }
    if (place.kind === 'state' && place.name !== place.within)
      keys.push(place.parent);
    if (key !== 'world') keys.push('world');
    return keys.map((k) => ({
      key: k,
      name: describe(k).name,
      ...total(members(k)),
    }));
  }

  /**
   * A center, half width and half height (km) that frame a region. The far ends that hold 1%
   * of its people are left out, so the United States frames its mainland.
   */
  function frame(key) {
    const list = members(key).filter((i) => hasShape[i]);
    if (!list.length || key === 'world') return null;
    if (list.length === 1) {
      const [lon, lat] = centers[list[0]];
      const s = shapes[list[0]];
      return {
        lon,
        lat,
        wideKm: Math.max(3, distanceKm(s.west, lat, s.east, lat) / 2),
        highKm: Math.max(3, distanceKm(lon, s.south, lon, s.north) / 2),
      };
    }
    // Longitudes from the emptiest meridian, so the dateline splits nothing.
    const lons = list.map((i) => centers[i][0]).sort((a, b) => a - b);
    let seam = -180;
    let widest = lons[0] + 360 - lons.at(-1);
    for (let i = 1; i < lons.length; i++)
      if (lons[i] - lons[i - 1] > widest) {
        widest = lons[i] - lons[i - 1];
        seam = lons[i];
      }
    const from = (lon) => (((lon - seam) % 360) + 360) % 360;
    const weigh = (value) => {
      const rows = list
        .map((i) => [value(centers[i]), population[i] + 1])
        .sort((a, b) => a[0] - b[0]);
      const all = rows.reduce((sum, row) => sum + row[1], 0);
      const at = (share) => {
        let seen = 0;
        for (const row of rows) {
          seen += row[1];
          if (seen >= all * share) return row[0];
        }
        return rows.at(-1)[0];
      };
      return [at(0.01), at(0.99)];
    };
    const [west, east] = weigh((c) => from(c[0]));
    const [south, north] = weigh((c) => c[1]);
    const lon = wrap((west + east) / 2 + seam);
    const lat = (south + north) / 2;
    const half = distanceKm(
      wrap(west + seam),
      lat,
      lon,
      lat,
    );
    return {
      lon,
      lat,
      wideKm: Math.max(10, half) * 1.12,
      highKm: Math.max(10, distanceKm(lon, south, lon, lat)) * 1.12,
    };
  }

  /** What is inside a test of area centers, biggest gap first. */
  function gather(test) {
    const list = [];
    for (let i = 0; i < count; i++)
      if (centers[i] && test(centers[i][0], centers[i][1])) list.push(i);
    return {
      ...total(list),
      areas: list.length,
      rows: byGap(list.map(areaRow)),
    };
  }

  return {
    describe,
    inside,
    levels,
    frame,
    total: (key) => total(members(key)),
    center: (i) => centers[i],
    /** Areas whose middle is within a distance of a place. */
    within: (lon, lat, km) =>
      gather((x, y) => distanceKm(lon, lat, x, y) <= km),
    /** Areas whose middle is inside a drawn ring of [lon, lat]. */
    withinRing: (ring) => gather(ringTest(ring)),

    /** Countries, then states, then areas whose name holds every word. */
    search(query, limit = 8) {
      const words = fold(String(query)).split(/[\s,]+/).filter(Boolean);
      if (!words.length) return [];
      const found = [];
      /** An exact own name first, then the bigger kind of place. */
      const add = (key, own, name, people, tier) => {
        const text = fold(name);
        if (!words.every((word) => text.includes(word))) return;
        const exact = fold(own) === words.join(' ') ? 0 : 1;
        const starts = text.startsWith(words[0]) ? 0 : 1;
        found.push({ key, name, order: [exact, starts, tier, -people] });
      };
      for (const [id, name] of countries) add(`c${id}`, name, name, 0, 0);
      for (const [id, name, k] of states)
        if (name)
          add(`s${id}`, name, `${name}, ${countries[k][1]}`, 0, 1);
      for (let i = 0; i < count; i++)
        add(`a${ids[i]}`, table.names[i], areas.nameAt(i), population[i], 2);
      return found
        .sort((a, b) => {
          for (let k = 0; k < 4; k++)
            if (a.order[k] !== b.order[k]) return a.order[k] - b.order[k];
          return 0;
        })
        .slice(0, limit)
        .map(({ key, name }) => ({ key, name, kind: describe(key).kind }));
    },

    /** Areas with far more churches than their people would explain. */
    outliers(limit = 20) {
      const rows = [];
      for (let i = 0; i < count; i++)
        if (churches[i] >= 100 && churches[i] >= needed[i] * 20)
          rows.push({ ...areaRow(i), name: areas.nameAt(i) });
      return rows
        .sort(
          (a, b) =>
            b.churches - b.needed - (a.churches - a.needed),
        )
        .slice(0, limit);
    },
  };
}
