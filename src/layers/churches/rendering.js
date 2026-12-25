/** Paints the areas as map imagery, so they drape on terrain and 3D tiles. */
import { findFrame, findGlobe } from '../../render/rendererOf.js';
import { COLOR_MODES } from './colors.js';

const TILE = 512;
const MAX_LEVEL = 10;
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

/** A ring's box; one that crosses the dateline keeps its larger side. */
function ringBox(ring) {
  const first = ring[0][0];
  const points = ring.map(([lon, lat]) => [
    lon + Math.round((first - lon) / 360) * 360,
    lat,
  ]);
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return {
    points,
    west: Math.min(...lons),
    east: Math.max(...lons),
    south: Math.min(...lats),
    north: Math.max(...lats),
  };
}

/** Paint one geographic tile: level 0 is two 180° tiles, row 0 the north. */
export function paintTile(areas, tile, canvas, mode = 'progress') {
  const { bands: colors, bandAt } = COLOR_MODES[mode];
  const span = 180 / 2 ** tile.level;
  const west = -180 + tile.x * span;
  const north = 90 - tile.y * span;
  const east = west + span;
  const south = north - span;
  const scale = canvas.width / span;
  const x = (lon) => (lon - west) * scale;
  const y = (lat) => (north - lat) * scale;
  const bands = colors.map(() => []);
  for (let i = 0; i < areas.count; i++) {
    const s = areas.shapes[i];
    if (s.east < west || s.west > east || s.north < south || s.south > north)
      continue;
    bands[bandAt(areas, i)].push(s);
  }
  const ctx = canvas.getContext('2d');
  bands.forEach((shapes, band) => {
    if (!shapes.length) return;
    ctx.beginPath();
    for (const shape of shapes) trace(ctx, shape, x, y);
    ctx.fillStyle = colors[band].color;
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
  let strength = 0.6;
  /** Drawn marks on the ground (a distance, a shape) by name. */
  const marks = new Map();
  const render = () => findFrame(viewer)?.requestRender('churches');

  /** Paint one picture over a box, wide enough for its lines. */
  function drape(box, padding, paint) {
    const imagery = findGlobe(viewer)?.imagery;
    if (!imagery) return null;
    const pad = Math.max(box.east - box.west, box.north - box.south) * padding;
    const west = Math.max(-180, box.west - pad);
    const east = Math.min(180, box.east + pad);
    const south = Math.max(-90, box.south - pad);
    const north = Math.min(90, box.north + pad);
    // Square pixels on the ground: a degree of longitude shrinks with latitude.
    const squash = Math.max(
      0.1,
      Math.cos((((north + south) / 2) * Math.PI) / 180),
    );
    const wide = (east - west) * squash;
    const scale = HIGHLIGHT_PX / Math.max(wide, north - south);
    const canvas = createCanvas();
    canvas.width = Math.max(2, Math.round(wide * scale));
    canvas.height = Math.max(2, Math.round((north - south) * scale));
    paint(
      canvas.getContext('2d'),
      (lon) => (lon - west) * squash * scale,
      (lat) => (north - lat) * scale,
    );
    const handle = imagery.add({
      kind: 'single-image',
      image: canvas,
      rectangle: { west, south, east, north },
      zOrder: CHURCHES_IMAGERY_Z + 0.01,
    });
    handle.show = shown;
    return handle;
  }

  return {
    init(next) {
      viewer = next;
    },
    /** Paint the areas again, after their counts changed. */
    paint(areas, mode) {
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
        drawTile: (tile, canvas) => paintTile(areas, tile, canvas, mode),
      });
      layer.show = shown;
      layer.alpha = strength;
      old?.remove();
      render();
    },
    /** Outline one area, or none with null. */
    select(shape) {
      highlight?.remove();
      highlight = shape
        ? drape(shape, 0.03, (ctx, x, y) => {
            ctx.beginPath();
            trace(ctx, shape, x, y);
            ctx.lineJoin = 'round';
            ctx.lineWidth = 14;
            ctx.strokeStyle = '#10191e';
            ctx.stroke();
            ctx.lineWidth = 8;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
          })
        : null;
      render();
    },
    /**
     * Draw a named ring of [lon, lat] on the ground, or remove it with null.
     * An open ring is a line still being drawn.
     */
    mark(name, ring, { open = false, bold = false } = {}) {
      marks.get(name)?.remove();
      marks.delete(name);
      if (ring?.length > 1) {
        const box = ringBox(ring);
        const handle = drape(box, 0.04, (ctx, x, y) => {
          ctx.beginPath();
          box.points.forEach(([lon, lat], i) =>
            i ? ctx.lineTo(x(lon), y(lat)) : ctx.moveTo(x(lon), y(lat)),
          );
          if (!open) {
            ctx.closePath();
            ctx.fillStyle = 'rgba(255,255,255,0.1)';
            ctx.fill();
          }
          ctx.lineJoin = 'round';
          ctx.lineWidth = bold ? 18 : 9;
          ctx.strokeStyle = 'rgba(16,25,30,0.75)';
          ctx.stroke();
          ctx.lineWidth = bold ? 11 : 5;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        });
        if (handle) marks.set(name, handle);
      }
      render();
    },
    /** How strongly the colors cover the map, 0 to 1. */
    setStrength(next) {
      strength = next;
      if (layer) layer.alpha = next;
      render();
    },
    setShown(next) {
      shown = next;
      if (layer) layer.show = next;
      if (highlight) highlight.show = next;
      for (const mark of marks.values()) mark.show = next;
      if (viewer) render();
    },
    destroy() {
      layer?.remove();
      highlight?.remove();
      for (const mark of marks.values()) mark.remove();
      marks.clear();
      layer = highlight = viewer = null;
    },
  };
}
