/**
 * What this build and this page offer.
 *
 * The page opens as the church map; `/?full=1` opens the whole of God's Eye
 * View. The hosted site (`npm run build:hosted`) runs its live feeds as one
 * server function (server/hosted/), which leaves out what tracks planes,
 * ships and people, and what spends money on AI.
 */
export const HOSTED = import.meta.env?.VITE_HOSTED === '1';

/** Whether this page is the church map, rather than the full app. */
export const CHURCH_MAP = !new URLSearchParams(
  globalThis.location?.search ?? '?full=1',
).has('full');

const HOSTED_LAYERS = new Set([
  'churches',
  // Natural disasters and weather
  'local-firms',
  'fire-perimeters',
  'earthquakes',
  'weather-cyclones',
  'weather-lightning',
  'weather-radar',
  'weather-satellite',
  'wind',
  'air-quality',
  // War and security
  'news',
  'military-installations',
  'gnss-integrity',
  'drone-airspace',
  // Cameras and photos
  'cctv',
  'street-level',
  'recent-imagery',
  'radio',
  // Files that need no server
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
  '#v=2&lat=16&lon=-78&alt=13000000&heading=360&pitch=-90&roll=0&style=normal&bloom=0&sharpen=0&sc=0&cr=0&l=ch';
