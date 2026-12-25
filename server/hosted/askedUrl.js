/**
 * The address a visitor asked for, from what a rewrite hands the function.
 * The rewrite names the path `feed`; the host may add it to the query, and may
 * give the function's own path in place of the one asked for.
 */
export function askedUrl(url) {
  const [path, search = ''] = url.split('?', 2);
  const kept = [];
  let feed = [];
  for (const part of search.split('&').filter(Boolean)) {
    const [name, value = ''] = part.split('=', 2);
    if (name === 'feed') feed.push(decodeURIComponent(value));
    else kept.push(part);
  }
  feed = feed.join('/').replace(/^\/+/, '');
  const asked =
    /^\/api\/live(\.js)?\/?$/.test(path) && feed ? `/api/${feed}` : path;
  return kept.length ? `${asked}?${kept.join('&')}` : asked;
}
