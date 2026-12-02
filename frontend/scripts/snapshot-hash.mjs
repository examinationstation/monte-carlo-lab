// Same key and hash as src/snapshot/replay.ts: change both together (tests/snapshot/replay.test.ts pins the hash).
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`
  return JSON.stringify(v)
}

export function snapshotHash(s) {
  const fnv = (seed) => {
    let h = seed >>> 0
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    return h.toString(16).padStart(8, '0')
  }
  return fnv(0x811c9dc5) + fnv(0x01000193 ^ 0x5bd1e995)
}

export function snapshotKey(method, p, body) {
  let b = ''
  if (body) {
    try {
      b = stableJson(JSON.parse(body))
    } catch {
      b = body
    }
  }
  return `${method.toUpperCase()} ${p} ${b}`
}
