/** Paints the areas as map imagery, so they drape on terrain and 3D tiles. */
import { findFrame, findGlobe } from '../../render/rendererOf.js';
import { PROGRESS_BANDS } from './areas.js';

const TILE = 512;
const MAX_LEVEL = 10;
const FILL_ALPHA = 0.6;
/** Over the base map, under heat and weather. */
const CHURCHES_IMAGERY_Z = 0.25;
const HIGHLIGHT_PX = 1024;

function trace(ctx, shape, x, y) {
  for (const rings of shape.polygons)
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2)
        if (i) ctx.lineTo(x(ring[i]), y(ring[i + 1]));
        else ctx.moveTo(x(ring[i]), y(ring[i + 1]));
      ctx.closePath();
    }
}

/** Paint one geographic tile: level 0 is two 180° tiles, row 0 the north. */
export function paintTile(areas, tile, canvas) {
  const span = 180 / 2 ** tile.level;
  const west = -180 + tile.x * span;
  const north = 90 - tile.y * span;
  const east = west + span;
  const south = north - span;
  const scale = canvas.width / span;
  const x = (lon) => (lon - west) * scale;
  const y = (lat) => (north - lat) * scale;
  const bands = PROGRESS_BANDS.map(() => []);
  for (let i = 0; i < areas.count; i++) {
    const s = areas.shapes[i];
    if (s.east < west || s.west > east || s.north < south || s.south > north)
      continue;
    bands[areas.bandAt(i)].push(s);
  }
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = FILL_ALPHA;
  bands.forEach((shapes, band) => {
    if (!shapes.length) return;
    ctx.beginPath();
    for (const shape of shapes) trace(ctx, shape, x, y);
    ctx.fillStyle = PROGRESS_BANDS[band].color;
    ctx.fill('evenodd');
  });
  // Borders would only darken the map from far out.
  if (tile.level < 3) return;
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = '#141e1e';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const shapes of bands) for (const s of shapes) trace(ctx, s, x, y);
  ctx.stroke();
}

export function createChurchesRendering({
  createCanvas = () => document.createElement('canvas'),
} = {}) {
  let viewer = null;
  let layer = null;
  let highlight = null;
  let shown = false;
  const render = () => findFrame(viewer)?.requestRender('churches');

  return {
    init(next) {
      viewer = next;
    },
    /** Paint the areas again, after their counts changed. */
    paint(areas) {
      const imagery = findGlobe(viewer)?.imagery;
      if (!imagery) throw new Error('Globe imagery unavailable');
      const old = layer;
      layer = imagery.add({
        kind: 'canvas',
        tiling: 'geographic',
        tileSize: TILE,
        minLevel: 0,
        maxLevel: MAX_LEVEL,
        zOrder: CHURCHES_IMAGERY_Z,
        drawTile: (tile, canvas) => paintTile(areas, tile, canvas),
      });
      layer.show = shown;
      old?.remove();
      render();
    },
    /** Outline one area, or none with null. */
    select(shape) {
      highlight?.remove();
      highlight = null;
      const imagery = findGlobe(viewer)?.imagery;
      if (shape && imagery) {
        const pad = Math.max(
          shape.east - shape.west,
          shape.north - shape.south,
        );
        const west = Math.max(-180, shape.west - pad * 0.03);
        const east = Math.min(180, shape.east + pad * 0.03);
        const south = Math.max(-90, shape.south - pad * 0.03);
        const north = Math.min(90, shape.north + pad * 0.03);
        const scale = HIGHLIGHT_PX / Math.max(east - west, north - south);
        const canvas = createCanvas();
        canvas.width = Math.max(2, Math.round((east - west) * scale));
        canvas.height = Math.max(2, Math.round((north - south) * scale));
        const ctx = canvas.getContext('2d');
        ctx.beginPath();
        trace(
          ctx,
          shape,
          (lon) => (lon - west) * scale,
          (lat) => (north - lat) * scale,
        );
        ctx.lineJoin = 'round';
        ctx.lineWidth = 10;
        ctx.strokeStyle = '#39d0ff';
        ctx.stroke();
        highlight = imagery.add({
          kind: 'single-image',
          image: canvas,
          rectangle: { west, south, east, north },
          zOrder: CHURCHES_IMAGERY_Z + 0.01,
        });
        highlight.show = shown;
      }
      render();
    },
    setShown(next) {
      shown = next;
      if (layer) layer.show = next;
      if (highlight) highlight.show = next;
      if (viewer) render();
    },
    destroy() {
      layer?.remove();
      highlight?.remove();
      layer = highlight = viewer = null;
    },
  };
}
