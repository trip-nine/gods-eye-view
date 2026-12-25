import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { askedUrl } from './askedUrl.js';
import {
  createHostedHandler,
  createRouter,
  mountPlugins,
  plainRequest,
  sharedSeconds,
  withForecastFirst,
} from './handler.js';

async function ask(handler, path, headers = {}) {
  const server = http.createServer(handler).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}${path}`,
      { headers },
    );
    return { response, text: await response.text() };
  } finally {
    server.close();
  }
}
const plugin = (route, handle) => ({
  configureServer: (server) => server.middlewares.use(route, handle),
});

test('a feed gets its own path and the visitor’s address, not the host’s headers', async () => {
  const seen = [];
  const handler = createHostedHandler({
    load: async () => [
      plugin('/api/firms', (req, res) => {
        seen.push(req.url, req.socket.remoteAddress, Object.keys(req.headers));
        res.end('ok');
      }),
    ],
  });
  const { response, text } = await ask(handler, '/api/firms/world?day=1', {
    'x-real-ip': '203.0.113.9',
    'x-forwarded-for': '10.0.0.1',
    'x-vercel-id': 'abc',
  });
  assert.equal(text, 'ok');
  assert.equal(seen[0], '/world?day=1');
  assert.equal(seen[1], '203.0.113.9');
  assert.deepEqual(
    seen[2].filter((name) => /forwarded|vercel|real-ip/.test(name)),
    [],
  );
  assert.match(response.headers.get('cdn-cache-control'), /s-maxage=600/);
});

test('failed answers and unlisted routes are never shared', async () => {
  const handler = createHostedHandler({
    load: async () => [
      plugin('/api/firms', (_req, res) => {
        res.statusCode = 503;
        res.end('{}');
      }),
    ],
  });
  const failed = await ask(handler, '/api/firms');
  assert.equal(failed.response.status, 503);
  assert.equal(failed.response.headers.get('cdn-cache-control'), null);
  const empty = createHostedHandler({
    load: async () => [
      plugin('/api/wind', (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"unavailable":true}');
      }),
      plugin('/api/news', (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write('{"rows":');
        res.end('[1]}');
      }),
    ],
  });
  const down = await ask(empty, '/api/wind');
  assert.equal(down.text, '{"unavailable":true}');
  assert.equal(down.response.headers.get('cdn-cache-control'), null);
  const streamed = await ask(empty, '/api/news');
  assert.equal(streamed.text, '{"rows":[1]}');
  assert.match(streamed.response.headers.get('content-type'), /json/);
  assert.match(streamed.response.headers.get('cdn-cache-control'), /s-maxage/);
  const missing = await ask(handler, '/api/setup/keys');
  assert.equal(missing.response.status, 404);
  assert.equal(sharedSeconds('/api/geocode?q=x'), 0);
});

test('a route takes only its own paths', async () => {
  const router = createRouter();
  const hits = [];
  router.use('/api/air-quality/model', () => hits.push('model'));
  router.use('/api/air-quality', () => hits.push('field'));
  await router.handle({ url: '/api/air-quality/model?x=1' }, {});
  await router.handle({ url: '/api/air-quality' }, {});
  assert.deepEqual(hits, ['model', 'field']);
});

test('a request with no known address is still one visitor', () => {
  const req = plainRequest({ headers: {}, socket: {} });
  assert.equal(req.socket.remoteAddress, 'unknown');
});

test('the rewrite’s own parameter never reaches a feed', () => {
  assert.equal(
    askedUrl('/api/cctv/sources?feed=cctv%2Fsources&a=1'),
    '/api/cctv/sources?a=1',
  );
  assert.equal(askedUrl('/api/live?feed=cctv/sources'), '/api/cctv/sources');
  assert.equal(
    askedUrl('/api/live?feed=news&feed=hotspots&x=%2F'),
    '/api/news/hotspots?x=%2F',
  );
  assert.equal(askedUrl('/api/firms'), '/api/firms');
});

test('a wind grid is answered by a server that never gave its manifest', async () => {
  const asked = [];
  let loaded = false;
  const plugin = {
    configureServer(server) {
      server.middlewares.use('/api/wind', async (req, res) => {
        asked.push(req.url);
        if (req.url.startsWith('/manifest')) loaded = true;
        res.writeHead(loaded ? 200 : 404);
        res.end('grid');
      });
    },
  };
  const router = mountPlugins([withForecastFirst(plugin)]);
  let status;
  await router.handle(
    { method: 'GET', url: '/api/wind/grid/a.bin?model=gfs' },
    { writeHead: (code) => (status = code), end() {} },
  );
  assert.equal(status, 200);
  assert.deepEqual(asked, ['/manifest?model=gfs', '/grid/a.bin?model=gfs']);
});
