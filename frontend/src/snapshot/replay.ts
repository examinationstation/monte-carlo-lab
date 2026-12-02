/**
 * Snapshot mode (build with VITE_SNAPSHOT=1): every API call is answered from files recorded from real runs
 * of the local backend (`scripts/record-snapshot.mjs`), so the built site can be hosted as static files.
 * Nothing is invented: a request that was not recorded gets a plain explanation instead of a result.
 */
export const SNAPSHOT = import.meta.env.VITE_SNAPSHOT === '1'

/** JSON with object keys sorted, so the same request body always gives the same key. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

/** Two 32 bit FNV-1a hashes with different offsets, as 16 hex characters (the recorded file name). */
export function snapshotHash(s: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(16).padStart(8, '0')
  }
  return fnv(0x811c9dc5) + fnv(0x01000193 ^ 0x5bd1e995)
}

/** The key of one API call: method, path with query, and the normalised JSON body. */
export function snapshotKey(method: string, path: string, body?: string | null): string {
  let b = ''
  if (body) {
    try {
      b = stableJson(JSON.parse(body))
    } catch {
      b = body
    }
  }
  return `${method.toUpperCase()} ${path} ${b}`
}

export const SNAPSHOT_MISS =
  'This is a snapshot of the lab, so it can only show runs that were recorded. Use the default settings to see recorded results, or run the lab on your own computer to try new ones.'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Answer one API call from the recorded files (relative to the page, so it works from any folder). */
export async function snapshotFetch(path: string, init?: RequestInit): Promise<Response> {
  if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const method = init?.method ?? 'GET'
  const key = snapshotKey(method, path, typeof init?.body === 'string' ? init.body : null)
  let res: Response | null = null
  try {
    res = await fetch(`./snapshot/${snapshotHash(key)}.json`, { signal: init?.signal })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
  }
  if (res && res.ok) {
    try {
      const rec = (await res.json()) as { status: number; body: unknown }
      return json(rec.status, rec.body)
    } catch {
      /* fall through to the miss answer */
    }
  }
  // Symbol suggestions outside the recorded ones simply have no matches.
  if (method === 'GET' && path.startsWith('/symbols')) return json(200, [])
  return json(503, { detail: SNAPSHOT_MISS })
}

/** When the snapshot was recorded (written by the recorder), for the banner. */
export async function snapshotMeta(): Promise<{ recorded: string; runs: number } | null> {
  try {
    const r = await fetch('./snapshot/meta.json')
    return r.ok ? ((await r.json()) as { recorded: string; runs: number }) : null
  } catch {
    return null
  }
}
