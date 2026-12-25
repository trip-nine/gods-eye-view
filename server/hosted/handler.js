/**
 * The hosted site's live feeds, as one request handler.
 *
 * Locally the feeds are Vite plugins (server/providers/local.js). A hosted
 * site has no Vite, so this mounts the same plugins on a small router that a
 * serverless function can call. It takes only the feeds the church map shows:
 * none that track planes, ships or trains, none that spend money on AI, and
 * never the page that saves keys. Keys come from the host's environment and
 * stay on the server.
 */
import { EventEmitter } from 'node:events';
import { accessSync, constants, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * How long the host's network may answer for the server, seconds, by route.
 * Each visitor is then served from near them, and the feeds are asked once.
 */
export const SHARED_SECONDS = Object.freeze([
  ['/api/cctv/sources', 900],
  ['/api/cctv/frame', 15],
  ['/api/firms', 600],
  ['/api/fire-perimeters', 900],
  ['/api/cyclones', 900],
  ['/api/weather/manifest', 120],
  ['/api/weather/', 3600],
  // Short, so it never names a forecast grid the servers have let go.
  ['/api/wind/manifest', 300],
  ['/api/wind', 1800],
  ['/api/news', 300],
  ['/api/gnss-integrity', 600],
  ['/api/drone-airspace', 86400],
  ['/api/military-installations', 86400],
  ['/api/air-quality', 1800],
]);

export const sharedSeconds = (url) =>
  SHARED_SECONDS.find(([route]) => url.startsWith(route))?.[1] ?? 0;

/** A connect-style router: mounted paths, in order, first answer wins. */
export function createRouter() {
  const stack = [];
  return {
    use(route, handle) {
      if (typeof route === 'function') stack.push(['', route]);
      else stack.push([route.replace(/\/$/, ''), handle]);
    },
    async handle(req, res) {
      const url = req.url;
      let at = 0;
      const next = async (error) => {
        if (error) throw error;
        while (at < stack.length) {
          const [route, handle] = stack[at++];
          if (
            url !== route &&
            !url.startsWith(`${route}/`) &&
            !url.startsWith(`${route}?`)
          )
            if (route) continue;
          const rest = url.slice(route.length);
          req.url = rest.startsWith('/') ? rest : `/${rest}`;
          req.originalUrl = url;
          await handle(req, res, next);
          return;
        }
        res.writeHead(404, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end('{"error":"Unknown API route"}');
      };
      await next();
    },
  };
}

/**
 * The request as the feeds expect it: the visitor's own address, over https,
 * without the host's forwarding headers. On Vercel `x-real-ip` is set by the
 * platform, which drops one a visitor sends.
 */
export function plainRequest(req) {
  const visitor = String(req.headers['x-real-ip'] ?? '').trim();
  for (const name of Object.keys(req.headers))
    if (
      /^(x-forwarded-|x-vercel-|x-real-ip$|forwarded$|via$|x-matched-path$)/.test(
        name,
      )
    )
      delete req.headers[name];
  const socket = Object.create(req.socket ?? null, {
    remoteAddress: { value: visitor || 'unknown' },
    encrypted: { value: true },
  });
  Object.defineProperty(req, 'socket', { value: socket, configurable: true });
  return req;
}

/** A whole small answer that says it has nothing: a missing key, a feed down. */
function reportsFailure(res, body) {
  if (body === undefined || body === null) return true;
  if (res.getHeader('content-encoding') || body.length > 4096) return false;
  return /"error"\s*:|"unavailable"\s*:\s*true/.test(String(body));
}

/**
 * Let the host's network keep good answers for a while. The headers wait for
 * the first of the body, so a 200 that carries an error is not kept.
 */
function shareAnswers(req, res) {
  const seconds = req.method === 'GET' ? sharedSeconds(req.url) : 0;
  if (!seconds) return;
  const { writeHead, write, end } = res;
  let head = null;
  function send(good) {
    res.writeHead = writeHead;
    res.write = write;
    res.end = end;
    const [status = res.statusCode, ...rest] = head ?? [];
    if (good && status === 200)
      res.setHeader(
        'CDN-Cache-Control',
        `public, s-maxage=${seconds}, stale-while-revalidate=${seconds * 8}`,
      );
    if (head) res.writeHead(status, ...rest);
  }
  res.writeHead = (...args) => {
    head = args;
    return res;
  };
  res.write = (...args) => {
    send(true);
    return res.write(...args);
  };
  res.end = (...args) => {
    const body = typeof args[0] === 'function' ? undefined : args[0];
    send(!reportsFailure(res, body));
    return res.end(...args);
  };
}

/** The feeds keep small caches beside the working folder; it must be writable. */
function useWritableFolder() {
  try {
    accessSync(process.cwd(), constants.W_OK);
  } catch {
    const folder = path.join(tmpdir(), 'church-map');
    mkdirSync(folder, { recursive: true });
    process.chdir(folder);
  }
}

/**
 * The wind feed keeps its grid in memory, named by its manifest. Here the two
 * requests can reach different servers, so load the forecast before the grid.
 */
export function withForecastFirst(plugin) {
  return {
    ...plugin,
    configureServer(server) {
      const middlewares = {
        use: (route, handle) =>
          server.middlewares.use(route, async (req, res, next) => {
            if (req.url.startsWith('/grid/')) {
              const query = new URL(req.url, 'http://localhost').search;
              const quiet = { setHeader() {}, writeHead() {}, end() {} };
              await handle({ method: 'GET', url: `/manifest${query}` }, quiet);
            }
            return handle(req, res, next);
          }),
      };
      return plugin.configureServer({ ...server, middlewares });
    },
  };
}

async function feeds() {
  // Read after the folder is set: some caches fix their path on import.
  useWritableFolder();
  const [
    { firmsProxy },
    { firePerimetersProxy },
    { cycloneProxy },
    { weatherProxy },
    { windProxy },
    { openAqProxy },
    { airQualityFieldProxy },
    { airQualityModelProxy },
    { newsProxy },
    { militaryInstallationsProxy },
    { gnssIntegrityProxy },
    { droneAirspaceProxy },
    { cctvProxy },
    { mapillaryProxy },
    { geocodeProxy, NOMINATIM_CACHE_DIR },
    { regionalBriefProxy },
    { weatherEffectsProxy },
    { terrainHeightsProxy },
    { defaultSourceRoot },
  ] = await Promise.all([
    import('../providers/firms.js'),
    import('../providers/firePerimeters.js'),
    import('../providers/cyclones.js'),
    import('../providers/weather.js'),
    import('../providers/wind.js'),
    import('../providers/openAq.js'),
    import('../providers/airQualityField.js'),
    import('../providers/regional/air-quality-model.js'),
    import('../providers/news.js'),
    import('../providers/military-installations.js'),
    import('../providers/gnssIntegrity.js'),
    import('../providers/droneAirspace.js'),
    import('../providers/cctv.js'),
    import('../providers/mapillary.js'),
    import('../providers/regional/place.js'),
    import('../providers/regional/briefing.js'),
    import('../providers/regional/weather-effects.js'),
    import('../providers/terrain.js'),
    import('../providers/common/source-root.js'),
  ]);
  return [
    firmsProxy(),
    firePerimetersProxy(),
    cycloneProxy(),
    weatherProxy(),
    withForecastFirst(windProxy()),
    openAqProxy(),
    airQualityFieldProxy(),
    airQualityModelProxy(),
    newsProxy(),
    militaryInstallationsProxy(),
    gnssIntegrityProxy(),
    droneAirspaceProxy(),
    cctvProxy({ sourceRoot: defaultSourceRoot }),
    mapillaryProxy(),
    geocodeProxy({ storageDir: NOMINATIM_CACHE_DIR }),
    regionalBriefProxy(),
    weatherEffectsProxy(),
    terrainHeightsProxy(),
  ];
}

/** Mount plugins made for Vite's server. */
export function mountPlugins(plugins) {
  const router = createRouter();
  const server = {
    middlewares: router,
    httpServer: new EventEmitter(),
    config: { root: process.cwd() },
  };
  for (const plugin of plugins) plugin.configureServer?.(server);
  return router;
}

/** @returns {(req: object, res: object) => Promise<void>} */
export function createHostedHandler({ load = feeds } = {}) {
  let ready = null;
  return async function handle(req, res) {
    try {
      ready ??= load().then(mountPlugins);
      const router = await ready;
      plainRequest(req);
      shareAnswers(req, res);
      await router.handle(req, res);
    } catch (error) {
      ready = ready && (await ready.catch(() => null)) ? ready : null;
      console.error('[Hosted feeds]', error);
      if (res.headersSent) return void res.end();
      res.writeHead(500, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end('{"error":"feed_failed"}');
    }
  };
}
