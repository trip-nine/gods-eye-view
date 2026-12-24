import { createChurchAreas } from './areas.js';

const PAGE = 1000;

/**
 * The church map's data: static files for areas and shapes, then the counts
 * added since that snapshot. Only counts per area are ever read here; church
 * names and addresses stay behind the admin sign-in.
 */
export function createChurchesSource({
  fetchImpl = (...args) => globalThis.fetch(...args),
  base = '/church-map/',
} = {}) {
  let areas = null;
  let config = null;

  async function get(name, signal) {
    const response = await fetchImpl(`${base}${name}`, { signal });
    if (!response.ok)
      throw new Error(`Church map unavailable (HTTP ${response.status})`);
    return response;
  }

  async function readAdded(signal) {
    config ??= await (await get('config.json', signal)).json();
    const { url, publishableKey } = config;
    const added = new Map();
    if (!url || !publishableKey) return added;
    for (let from = 0; ; from += PAGE) {
      const response = await fetchImpl(
        `${url}/rest/v1/area_totals?select=area_id,added&added=neq.0&order=area_id&limit=${PAGE}&offset=${from}`,
        { signal, headers: { apikey: publishableKey } },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = await response.json();
      for (const row of rows) added.set(Number(row.area_id), Number(row.added));
      if (rows.length < PAGE) return added;
    }
  }

  return {
    /** @returns {Promise<{ areas: object, changed: boolean, live: boolean }>} */
    async getSnapshot({ signal } = {}) {
      let changed = false;
      if (!areas) {
        const [table, bytes] = await Promise.all([
          get('areas.json', signal).then((r) => r.json()),
          get('shapes.bin', signal).then((r) => r.arrayBuffer()),
        ]);
        areas = createChurchAreas(table, new Uint8Array(bytes));
        changed = true;
      }
      try {
        changed = areas.setAdded(await readAdded(signal)) || changed;
        return { areas, changed, live: true };
      } catch (error) {
        if (signal?.aborted) throw error;
        // The published map still stands; only the newest adds are missing.
        console.warn('[Data:Churches] Recent additions unavailable:', error);
        return { areas, changed, live: false };
      }
    },
  };
}
