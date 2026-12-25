/**
 * The church map's areas: names, population, churches and the progress sums
 * per area, state, country and world. Pure; no DOM, no renderer.
 */
import { msg } from '../../i18n/index.js';
import { areaContains, decodeShapes } from './shapes.js';

/** Color bands, by share of the goal: one church for every 1,000 people. */
export const PROGRESS_BANDS = Object.freeze([
  { id: 'none', label: msg('None reported'), below: 0, color: '#ffffff' },
  { id: 'lt10', label: msg('Under 10%'), below: 0.1, color: '#be2828' },
  { id: 'lt25', label: msg('10–25%'), below: 0.25, color: '#d74632' },
  { id: 'lt50', label: msg('25–50%'), below: 0.5, color: '#eb823c' },
  { id: 'lt75', label: msg('50–75%'), below: 0.75, color: '#f5be5a' },
  { id: 'lt100', label: msg('75–99%'), below: 1, color: '#bec36e' },
  {
    id: 'reached',
    label: msg('Goal reached'),
    below: Infinity,
    color: '#3c9669',
  },
]);

/** The band index of a count against its goal. */
export function bandOf(churches, needed) {
  if (!(churches > 0)) return 0;
  const share = churches / needed;
  return PROGRESS_BANDS.findIndex((band, i) => i > 0 && share < band.below);
}

/** Churches an area needs: the goal rounded up, at least one. */
export const churchesNeeded = (population, peoplePerChurch) =>
  Math.max(1, Math.ceil(population / peoplePerChurch));

const isIntArray = (value, length) =>
  Array.isArray(value) &&
  value.length === length &&
  value.every(Number.isInteger);

/**
 * Join areas.json with shapes.bin.
 * @param {object} table areas.json
 * @param {Uint8Array} bytes shapes.bin
 */
export function createChurchAreas(table, bytes) {
  const count = table?.ids?.length;
  if (
    !count ||
    !isIntArray(table.ids, count) ||
    !isIntArray(table.state, count) ||
    !isIntArray(table.population, count) ||
    !isIntArray(table.reported, count) ||
    table.names?.length !== count ||
    !(table.peoplePerChurch > 0)
  )
    throw new Error('Malformed church areas');
  const shapes = decodeShapes(bytes);
  if (shapes.length !== count)
    throw new Error('Church areas and shapes do not match');

  const ids = new Int32Array(count);
  const needed = new Int32Array(count);
  const churches = Int32Array.from(table.reported);
  const indexOf = new Map();
  for (let i = 0, id = 0; i < count; i++) {
    id += table.ids[i];
    ids[i] = id;
    indexOf.set(id, i);
    needed[i] = churchesNeeded(table.population[i], table.peoplePerChurch);
  }
  /** Churches added since the snapshot, by area id. */
  let added = new Map();

  const sum = (label, member) => {
    const out = { label, population: 0, needed: 0, churches: 0 };
    for (let i = 0; i < count; i++) {
      if (!member(i)) continue;
      out.population += table.population[i];
      out.churches += churches[i];
    }
    out.needed = churchesNeeded(out.population, table.peoplePerChurch);
    return out;
  };

  return {
    table,
    count,
    ids,
    shapes,
    needed,
    churches,
    population: table.population,
    snapshot: table.snapshot ?? null,
    peoplePerChurch: table.peoplePerChurch,
    indexOf: (id) => indexOf.get(Number(id)) ?? -1,
    bandAt: (i) => bandOf(churches[i], needed[i]),

    /** "Balleza, Chihuahua, Mexico" */
    nameAt(i) {
      const [, state, country] = table.states[table.state[i]];
      return [table.names[i], state, table.countries[country][1]]
        .filter((part, at, all) => part && part !== all[at - 1])
        .join(', ');
    },

    /** The area at a place, or -1. */
    at(lon, lat) {
      for (let i = 0; i < count; i++)
        if (areaContains(shapes[i], lon, lat)) return i;
      return -1;
    },

    /**
     * Replace the churches added since the snapshot.
     * @param {Map<number, number>} next by area id
     * @returns {boolean} whether any area changed
     */
    setAdded(next) {
      let changed = false;
      for (const id of new Set([...added.keys(), ...next.keys()])) {
        const i = indexOf.get(id);
        if (i === undefined) continue;
        const total = Math.max(0, table.reported[i] + (next.get(id) ?? 0));
        if (total === churches[i]) continue;
        churches[i] = total;
        changed = true;
      }
      added = new Map(next);
      return changed;
    },

    /** Progress from the area up to the world, smallest first. */
    progressAt(i) {
      const stateAt = table.state[i];
      const [, stateName, countryAt] = table.states[stateAt];
      const levels = [sum(table.names[i], (k) => k === i)];
      if (stateName && stateName !== table.names[i])
        levels.push(sum(stateName, (k) => table.state[k] === stateAt));
      const country = table.countries[countryAt][1];
      if (country !== levels.at(-1).label)
        levels.push(
          sum(country, (k) => table.states[table.state[k]][2] === countryAt),
        );
      levels.push(sum('World', () => true));
      return levels;
    },

    /** Areas whose name holds every word of a query, biggest first. */
    search(query, limit = 12) {
      const fold = (text) =>
        text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
      const words = fold(String(query))
        .split(/[\s,]+/)
        .filter(Boolean);
      if (!words.length) return [];
      const found = [];
      for (let i = 0; i < count; i++) {
        const name = fold(this.nameAt(i));
        if (!words.every((word) => name.includes(word))) continue;
        found.push([
          name.startsWith(words[0]) ? 0 : 1,
          -table.population[i],
          i,
        ]);
      }
      return found
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .slice(0, limit)
        .map(([, , i]) => i);
    },
  };
}
