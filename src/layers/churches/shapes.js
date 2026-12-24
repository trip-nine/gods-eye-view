/**
 * The packed area shapes: written by scripts/churches/build-areas.mjs, read by
 * the churches layer and the admin page. Pure; no DOM.
 *
 * Layout: varint area count, then per area: polygon count, per polygon: ring
 * count, per ring: point count and zigzag-varint lon/lat deltas, in 1e-4
 * degrees. Deltas restart from 0,0 at each area.
 */
const SCALE = 1e4;

/** @param {number[][][][][]} areas polygons > rings > [lon, lat] per area */
export function encodeShapes(areas) {
  const out = [];
  const uint = (n) => {
    while (n > 127) {
      out.push((n % 128) + 128);
      n = Math.floor(n / 128);
    }
    out.push(n);
  };
  const int = (n) => uint(n >= 0 ? n * 2 : -n * 2 - 1);
  uint(areas.length);
  for (const polygons of areas) {
    uint(polygons.length);
    let x = 0;
    let y = 0;
    for (const rings of polygons) {
      uint(rings.length);
      for (const ring of rings) {
        uint(ring.length);
        for (const [lon, lat] of ring) {
          const nx = Math.round(lon * SCALE);
          const ny = Math.round(lat * SCALE);
          int(nx - x);
          int(ny - y);
          x = nx;
          y = ny;
        }
      }
    }
  }
  return Uint8Array.from(out);
}

/**
 * @param {Uint8Array} bytes
 * @returns {{ west: number, south: number, east: number, north: number, polygons: Float32Array[][] }[]}
 */
export function decodeShapes(bytes) {
  let at = 0;
  const uint = () => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (at >= bytes.length) throw new Error('Truncated area shapes');
      const byte = bytes[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  };
  const int = () => {
    const n = uint();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  };
  const areas = new Array(uint());
  for (let i = 0; i < areas.length; i++) {
    let x = 0;
    let y = 0;
    let west = Infinity;
    let south = Infinity;
    let east = -Infinity;
    let north = -Infinity;
    const polygons = new Array(uint());
    for (let p = 0; p < polygons.length; p++) {
      const rings = new Array(uint());
      for (let r = 0; r < rings.length; r++) {
        const count = uint();
        const ring = new Float32Array(count * 2);
        for (let k = 0; k < count; k++) {
          x += int();
          y += int();
          const lon = x / SCALE;
          const lat = y / SCALE;
          ring[k * 2] = lon;
          ring[k * 2 + 1] = lat;
          if (lon < west) west = lon;
          if (lon > east) east = lon;
          if (lat < south) south = lat;
          if (lat > north) north = lat;
        }
        rings[r] = ring;
      }
      polygons[p] = rings;
    }
    areas[i] = { west, south, east, north, polygons };
  }
  return areas;
}

/** Whether a point is inside an area: its polygons less their holes. */
export function areaContains(area, lon, lat) {
  if (lon < area.west || lon > area.east) return false;
  if (lat < area.south || lat > area.north) return false;
  for (const rings of area.polygons) {
    let inside = false;
    for (const ring of rings)
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const yi = ring[i + 1];
        const yj = ring[j + 1];
        if (
          yi > lat !== yj > lat &&
          lon < ((ring[j] - ring[i]) * (lat - yi)) / (yj - yi) + ring[i]
        )
          inside = !inside;
      }
    if (inside) return true;
  }
  return false;
}
