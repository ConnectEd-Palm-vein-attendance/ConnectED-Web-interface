/*
 * Client for the sync hub (the CSG stand-in; later AppSync). Server-side only: the service
 * key lives in this process's environment and is never sent to a browser.
 *
 * Every hub write is idempotent by client_mutation_id and every read is a resumable feed, so
 * retrying after a timeout, a 5xx or a 429 is always safe.
 */
export class HubError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

export function createHub({ baseUrl, serviceKey, fetchImpl = fetch, timeoutMs = 30_000, retries = 3, sleep = wait }) {
  if (!baseUrl || !serviceKey) throw new Error('HUB_URL and HUB_SERVICE_KEY are required.')
  const root = baseUrl.replace(/\/+$/, '')

  async function request(method, path, body) {
    let lastError
    for (let attempt = 0; attempt <= retries; attempt++) {
      let delay = Math.min(500 * 2 ** attempt, 8000)
      try {
        const res = await fetchImpl(root + path, {
          method,
          headers: { 'x-service-key': serviceKey, accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        })
        const json = await res.json().catch(() => null)
        if (res.ok) return json
        lastError = new HubError(res.status, json?.error ?? `Hub answered ${res.status}.`)
        if (res.status !== 429 && res.status < 500) throw lastError // our fault: retrying won't help
        const ra = Number(res.headers.get('retry-after'))
        if (ra > 0) delay = Math.min(ra * 1000, 30_000)
      } catch (e) {
        if (e instanceof HubError && e.status < 500 && e.status !== 429) throw e
        lastError = e instanceof HubError ? e : new HubError(0, `Can't reach the sync service (${e?.name ?? 'error'}).`)
      }
      if (attempt < retries) await sleep(delay)
    }
    throw lastError
  }

  return {
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body),
  }
}

export function hubFromEnv(env = process.env) {
  return env.HUB_URL && env.HUB_SERVICE_KEY ? createHub({ baseUrl: env.HUB_URL, serviceKey: env.HUB_SERVICE_KEY }) : null
}
