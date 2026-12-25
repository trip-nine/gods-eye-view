/**
 * The admins' sign-in and records, over Supabase's HTTP API. The database
 * decides who may read or write (row-level security); this only carries the
 * signed-in person's token.
 */
const STORE = 'church-map:session';

export function createSession({
  url,
  publishableKey,
  storage = globalThis.localStorage,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
}) {
  let session = null;
  try {
    session = JSON.parse(storage.getItem(STORE));
  } catch {
    session = null;
  }

  function keep(next) {
    session = next;
    try {
      if (next) storage.setItem(STORE, JSON.stringify(next));
      else storage.removeItem(STORE);
    } catch {
      /* a private window: signed in until the page closes */
    }
  }

  async function call(path, { method = 'GET', body, headers, token } = {}) {
    const response = await fetchImpl(`${url}${path}`, {
      method,
      headers: {
        apikey: publishableKey,
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers,
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (response.ok) return data;
    const error = new Error(
      data?.msg || data?.message || `Request failed (${response.status})`,
    );
    error.status = response.status;
    throw error;
  }

  async function token() {
    if (!session) throw new Error('Sign in first');
    if (session.expiresAt - now() < 60_000) {
      try {
        const next = await call('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST',
          body: { refresh_token: session.refreshToken },
        });
        keep({
          accessToken: next.access_token,
          refreshToken: next.refresh_token,
          expiresAt: now() + next.expires_in * 1000,
        });
      } catch (error) {
        if (error.status >= 400 && error.status < 500) keep(null);
        throw error;
      }
    }
    return session.accessToken;
  }

  return {
    signedIn: () => Boolean(session),
    /** Read a sign-in link's answer from the address; true when it signed in. */
    acceptLink(hash) {
      const answer = new URLSearchParams(hash.replace(/^#/, ''));
      if (answer.get('error_description'))
        throw new Error(answer.get('error_description'));
      if (!answer.get('access_token') || !answer.get('refresh_token'))
        return false;
      keep({
        accessToken: answer.get('access_token'),
        refreshToken: answer.get('refresh_token'),
        expiresAt: now() + Number(answer.get('expires_in') || 0) * 1000,
      });
      return true;
    },
    sendLink: (email, redirectTo) =>
      call(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: 'POST',
        body: { email, create_user: true },
      }),
    async signOut() {
      const current = session?.accessToken;
      keep(null);
      if (current)
        await call('/auth/v1/logout', { method: 'POST', token: current }).catch(
          () => {},
        );
    },
    isAdmin: async () =>
      call('/rest/v1/rpc/is_church_admin', {
        method: 'POST',
        body: {},
        token: await token(),
      }),
    recent: async () =>
      call(
        '/rest/v1/churches?select=id,area_id,count,name,note,created_at&source=eq.admin&removed_at=is.null&order=created_at.desc&limit=20',
        { token: await token() },
      ),
    reports: async () =>
      call(
        '/rest/v1/church_reports?select=id,area_id,count,name,note,created_at&status=eq.new&order=created_at.desc&limit=30',
        { token: await token() },
      ),
    decideReport: async (id, status) =>
      call(`/rest/v1/church_reports?id=eq.${Number(id)}`, {
        method: 'PATCH',
        body: { status, reviewed_at: new Date(now()).toISOString() },
        headers: { Prefer: 'return=minimal' },
        token: await token(),
      }),
    add: async (record) =>
      call('/rest/v1/churches', {
        method: 'POST',
        body: record,
        headers: { Prefer: 'return=minimal' },
        token: await token(),
      }),
    remove: async (id) =>
      call(`/rest/v1/churches?id=eq.${Number(id)}`, {
        method: 'PATCH',
        body: { removed_at: new Date(now()).toISOString() },
        headers: { Prefer: 'return=minimal' },
        token: await token(),
      }),
  };
}

/** A latitude and longitude typed or pasted, or null. */
export function parseCoordinates(text) {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(
    text,
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Send a visitor's report. It waits for an admin and changes no count. */
export async function sendReport(
  { url, publishableKey },
  { areaId, count, name, note },
  fetchImpl = (...args) => globalThis.fetch(...args),
) {
  const response = await fetchImpl(`${url}/rest/v1/rpc/report_church`, {
    method: 'POST',
    headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_area_id: areaId,
      p_count: count,
      p_name: name,
      p_note: note,
    }),
  });
  if (response.ok) return;
  const answer = await response.json().catch(() => null);
  throw new Error(
    /too many reports/i.test(answer?.message)
      ? answer.message
      : 'The report could not be sent. Try again in a minute.',
  );
}
