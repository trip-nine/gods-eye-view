import { formatNumber, msg, t, tn } from '../../i18n/index.js';
import { toLonLatH } from '../../geo/ellipsoid.js';
import { inputFor } from '../../input/dispatcher.js';
import { PROGRESS_BANDS } from './areas.js';
import { createChurchesRendering } from './rendering.js';
export * from './areas.js';
export { createChurchesSource } from './source.js';

const CHURCHES_LAYER_ID = 'churches';
/** How soon a church an admin adds shows on an open map. */
const REFRESH_MS = 60_000;

/**
 * Churches: every area coloured by its progress toward one church for every
 * 1,000 people. A click opens the area's progress, up to the world.
 */
export function createChurchesLayer({
  source,
  picking = null,
  pointer = null,
  /** Shows an area's progress; null closes it. */
  showProgress = () => {},
  rendering = createChurchesRendering(),
  input = (viewer) => inputFor(viewer),
} = {}) {
  if (typeof source?.getSnapshot !== 'function')
    throw new TypeError('Churches require a snapshot source');
  let viewer = null;
  let panel = null;
  let enabled = false;
  let areas = null;
  let request = null;
  let lastUpdate = null;
  let error = null;
  let offClick = null;
  let selected = -1;

  function show(i) {
    selected = i;
    rendering.select(i < 0 ? null : areas.shapes[i]);
    publish();
  }
  function publish() {
    if (selected < 0) return showProgress(null);
    showProgress({
      areaId: areas.ids[selected],
      name: areas.nameAt(selected),
      peoplePerChurch: areas.peoplePerChurch,
      levels: areas.progressAt(selected),
      close: () => show(-1),
    });
  }
  function onClick(click) {
    if (!areas || (pointer && !pointer.isPointerFree())) return;
    if (picking?.clickCard(click)) return;
    // An aircraft, camera or marker drawn over the area takes the click.
    if (!click.surface) return;
    const place = click.ground();
    if (!place) return show(-1);
    const { lon, lat } = toLonLatH(place);
    show(areas.at(lon, lat));
  }

  const layer = {
    id: CHURCHES_LAYER_ID,
    name: 'Churches',
    icon: '⛪',
    source: 'Zúme · Finishing the Task',
    what: msg('Churches reported against the goal, by area'),
    updateInterval: REFRESH_MS,

    init(next, { panel: handle = null } = {}) {
      if (viewer) throw new Error('Churches layer is already initialized');
      viewer = next;
      panel = handle;
      rendering.init(viewer);
    },
    enable() {
      enabled = true;
      rendering.setShown(true);
      try {
        offClick ??= input(viewer)?.onClick(onClick) ?? null;
      } catch {
        offClick = null;
      }
    },
    disable() {
      enabled = false;
      request?.abort();
      request = null;
      offClick?.();
      offClick = null;
      if (selected >= 0) show(-1);
      rendering.setShown(false);
    },
    async update() {
      if (!enabled) return false;
      request?.abort();
      const mine = new AbortController();
      request = mine;
      try {
        const next = await source.getSnapshot({ signal: mine.signal });
        if (mine.signal.aborted || !enabled) return false;
        const first = !areas;
        areas = next.areas;
        if (next.changed || first) {
          rendering.paint(areas);
          publish();
        }
        lastUpdate = Date.now();
        error = next.live ? null : msg('Newest additions unavailable');
        panel?.invalidate();
        return true;
      } catch (cause) {
        if (mine.signal.aborted || !enabled) return false;
        console.warn('[Data:Churches] Load error:', cause);
        error = cause?.message || msg('Church map unavailable');
        panel?.invalidate();
        return false;
      } finally {
        if (request === mine) request = null;
      }
    },
    destroy() {
      layer.disable();
      rendering.destroy();
      viewer = panel = areas = null;
    },

    getRowControls() {
      const counts = PROGRESS_BANDS.map(() => 0);
      if (areas)
        for (let i = 0; i < areas.count; i++) counts[areas.bandAt(i)]++;
      return {
        chips: [],
        legend: PROGRESS_BANDS.map((band, i) => ({
          label: t(band.label),
          count: counts[i],
          color: band.color,
          blurb: tn(counts[i], '{count} area', '{count} areas', {
            count: formatNumber(counts[i]),
          }),
        })),
        info: t('Goal: one church for every 1,000 people'),
        infoTitle: t(
          'Areas are coloured by churches reported against that goal. Click an area for its progress.',
        ),
      };
    },
    getStats: () => ({
      count: areas?.count ?? 0,
      lastUpdate,
      stale: false,
      error,
    }),
  };
  return layer;
}
