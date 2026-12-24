/**
 * The hosted site is static files: no local server, so no live feeds. It
 * offers only the layers that load without one. Set by `npm run build:hosted`.
 */
export const HOSTED = import.meta.env?.VITE_HOSTED === '1';

const HOSTED_LAYERS = new Set([
  'churches',
  'earthquakes',
  'telegeography-submarine-cables',
  'local-dams',
  'local-datacenters',
  'sea-marks',
  'ski-pistes',
]);

/** Whether this build offers a layer. */
export const offersLayer = (id) => !HOSTED || HOSTED_LAYERS.has(id);

/** Where the map opens without a shared view: the Americas, churches on. */
export const OPENING_VIEW =
  '#v=2&lat=16&lon=-94&alt=9000000&heading=360&pitch=-90&roll=0&l=ch';
