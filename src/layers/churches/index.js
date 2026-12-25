import { formatNumber, msg, t, tn } from '../../i18n/index.js';
import { toLonLatH } from '../../geo/ellipsoid.js';
import { inputFor } from '../../input/dispatcher.js';
import { COLOR_MODES, colorMode } from './colors.js';
import { createRegions } from './regions.js';
import { createChurchesRendering } from './rendering.js';
export * from './areas.js';
export { createChurchesSource } from './source.js';

const CHURCHES_LAYER_ID = 'churches';
/** How soon a church an admin adds shows on an open map. */
const REFRESH_MS = 60_000;

/**
 * Churches: every area colored by its progress toward one church for every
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
  let regions = null;
  let mode = 'progress';
  const listeners = new Set();
  /** Takes a click on the map in place of the area's own panel. */
  let onPlace = null;
  const tell = () => {
    for (const listener of [...listeners]) listener();
  };

  function show(i) {
    selected = i;
    rendering.select(i < 0 ? null : areas.shapes[i]);
    publish();
  }
  function publish() {
    if (onPlace) return;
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
    if (!place) return onPlace ? undefined : show(-1);
    const { lon, lat } = toLonLatH(place);
    if (onPlace) onPlace({ lon, lat, index: areas.at(lon, lat) });
    else show(areas.at(lon, lat));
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
        if (first) regions = createRegions(areas);
        if (next.changed || first) {
          rendering.paint(areas, mode);
          publish();
          tell();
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
      viewer = panel = areas = regions = null;
      listeners.clear();
    },

    /**
     * What a map built around this layer uses in place of its own panel:
     * the areas and regions, the colors, and the marks on the ground.
     */
    map: {
      areas: () => areas,
      regions: () => regions,
      /** Hear the areas arrive and their counts change. */
      onChange(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      /** Take the clicks on the map; null gives them back. */
      takeClicks(listener) {
        onPlace = listener;
      },
      /** Outline an area by index, or none with -1. */
      outline(i) {
        selected = i;
        rendering.select(i < 0 || !areas ? null : areas.shapes[i]);
      },
      mark: (name, ring, options) => rendering.mark(name, ring, options),
      setStrength: (next) => rendering.setStrength(next),
      get colorBy() {
        return mode;
      },
      set colorBy(next) {
        if (colorMode(next) === mode) return;
        mode = colorMode(next);
        if (areas) rendering.paint(areas, mode);
        panel?.invalidate();
        tell();
      },
    },

    getRowControls() {
      const { bands, bandAt } = COLOR_MODES[mode];
      const counts = bands.map(() => 0);
      if (areas)
        for (let i = 0; i < areas.count; i++) counts[bandAt(areas, i)]++;
      return {
        chips: [],
        legend: bands.map((band, i) => ({
          label: t(band.label),
          count: counts[i],
          color: band.color,
          blurb: tn(counts[i], '{count} area', '{count} areas', {
            count: formatNumber(counts[i]),
          }),
        })),
        info: t('Goal: one church for every 1,000 people'),
        infoTitle: t(
          'Areas are colored by churches reported against that goal. Click an area for its progress.',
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
