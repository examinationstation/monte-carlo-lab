import type { GalleryCapture } from '../types'

/** A single stored figure may be at most this many characters of JSON (about 4 MB). */
export const MAX_FIGURE_CHARS = 4_000_000

function isDomNode(o: object): boolean {
  return typeof Node !== 'undefined' && o instanceof Node
}

/**
 * Turns anything a Plotly figure can hold into plain JSON: typed arrays become arrays, NaN and Infinity become
 * null, functions and DOM nodes are dropped, and every key starting with an underscore (Plotly's private state)
 * is dropped. Returns undefined for a value that must be dropped.
 */
export function toJsonSafe(v: unknown, seen: WeakSet<object> = new WeakSet(), depth = 0): unknown {
  if (v === null) return null
  switch (typeof v) {
    case 'number':
      return Number.isFinite(v) ? v : null
    case 'string':
    case 'boolean':
      return v
    case 'bigint':
      return Number(v)
    case 'undefined':
    case 'function':
    case 'symbol':
      return undefined
    default:
      break
  }
  const o = v as object
  if (isDomNode(o)) return undefined
  if (o instanceof Date) return Number.isNaN(o.getTime()) ? null : o.toISOString()
  if (ArrayBuffer.isView(o)) {
    if (o instanceof DataView) return undefined
    return Array.from(o as unknown as ArrayLike<number | bigint>, (n) => {
      const x = typeof n === 'bigint' ? Number(n) : n
      return Number.isFinite(x) ? x : null
    })
  }
  if (o instanceof ArrayBuffer) return undefined
  if (depth > 40 || seen.has(o)) return undefined
  seen.add(o)
  let out: unknown
  if (Array.isArray(o)) {
    out = o.map((x) => {
      const r = toJsonSafe(x, seen, depth + 1)
      return r === undefined ? null : r
    })
  } else {
    const rec: Record<string, unknown> = {}
    for (const k of Object.keys(o)) {
      if (k.startsWith('_')) continue
      const r = toJsonSafe((o as Record<string, unknown>)[k], seen, depth + 1)
      if (r !== undefined) rec[k] = r
    }
    out = rec
  }
  seen.delete(o)
  return out
}

/** Picks `n` evenly spaced elements, always keeping the first and the last. */
export function sampleEvenly<T>(arr: readonly T[], n: number): T[] {
  if (arr.length <= n || n < 2) return arr.slice()
  const out: T[] = []
  for (let i = 0; i < n; i++) out.push(arr[Math.round((i * (arr.length - 1)) / (n - 1))])
  return out
}

/** Thins every array longer than `target`, at any depth, with the same index choice for equal lengths (so x, y and z stay aligned). */
export function thinDeep(v: unknown, target: number): unknown {
  if (Array.isArray(v)) {
    const base = v.length > target ? sampleEvenly(v, target) : v
    return base.map((x) => thinDeep(x, target))
  }
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = thinDeep(x, target)
    return out
  }
  return v
}

function longestArray(v: unknown, depth = 0): number {
  if (Array.isArray(v)) {
    let m = v.length
    if (depth < 4) for (const x of v.slice(0, 3)) m = Math.max(m, longestArray(x, depth + 1))
    return m
  }
  if (v && typeof v === 'object' && depth < 6) {
    let m = 0
    for (const x of Object.values(v as Record<string, unknown>)) m = Math.max(m, longestArray(x, depth + 1))
    return m
  }
  return 0
}

export interface FigureJson {
  data: unknown[]
  layout: Record<string, unknown>
}

/** Keeps a figure under the size cap by thinning the traces (not the layout). */
export function capFigure(fig: FigureJson, maxChars = MAX_FIGURE_CHARS): { figure: FigureJson; thinned: boolean } {
  if (JSON.stringify(fig).length <= maxChars) return { figure: fig, thinned: false }
  let target = longestArray(fig.data)
  let best = fig
  while (target > 60) {
    target = Math.floor(target * 0.6)
    best = { data: thinDeep(fig.data, target) as unknown[], layout: fig.layout }
    if (JSON.stringify(best).length <= maxChars) return { figure: best, thinned: true }
  }
  return { figure: best, thinned: true }
}

const VIEW_STATE_KEYS = new Set(['uirevision', 'datarevision', 'editrevision', 'selectionrevision', 'width', 'height', 'autosize', 'dragmode', 'selections', 'selectdirection', 'activeselection'])

/** Layout keys the theme decides (colours, fonts, backgrounds, gridlines). Dropped from the key so a theme toggle is not a new chart. */
const THEME_KEYS = new Set([
  'font', 'tickfont', 'titlefont', 'paper_bgcolor', 'plot_bgcolor', 'bgcolor', 'bordercolor', 'gridcolor', 'linecolor', 'zerolinecolor',
  'hoverlabel', 'modebar', 'template', 'colorway', 'activecolor', 'spikecolor', 'tickcolor', 'color',
])

function stripTheme(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripTheme)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!THEME_KEYS.has(k)) out[k] = stripTheme(x)
    return out
  }
  return v
}

function stripViewState(layout: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(layout)) {
    if (VIEW_STATE_KEYS.has(k)) continue
    if (/^scene\d*$/.test(k) && v && typeof v === 'object') {
      const rest = { ...(v as Record<string, unknown>) }
      delete rest.camera
      out[k] = rest
    } else out[k] = v
  }
  return stripTheme(out) as Record<string, unknown>
}

function canon(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null'
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  const keys = Object.keys(v as object).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
}

/** 53 bit string hash (cyrb53): fast, stable, plenty for dedupe. */
export function hashString(s: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Stable key: kind, view, title and the data (charts) or rows (tables); view state such as the camera is ignored. */
export function contentKeyOf(c: GalleryCapture): string {
  const basis =
    c.kind === 'chart'
      ? { d: toJsonSafe(c.figure.data), l: stripViewState((toJsonSafe(c.figure.layout) ?? {}) as Record<string, unknown>) }
      : { c: toJsonSafe(c.columns), r: toJsonSafe(c.rows) }
  return `${c.kind}:${c.origin.view}:${hashString(`${c.title}\u0001${canon(basis)}`)}`
}

const THIN_NOTE = 'Long lines were thinned to keep this saved copy small.'

/** JSON-safe, size-capped copy of a capture, ready to store. */
export function normaliseCapture(c: GalleryCapture): GalleryCapture {
  const origin = toJsonSafe(c.origin) as GalleryCapture['origin']
  if (c.kind === 'chart') {
    const safe = toJsonSafe({ data: c.figure.data, layout: c.figure.layout }) as FigureJson
    const fig: FigureJson = {
      data: Array.isArray(safe?.data) ? safe.data : [],
      layout: safe?.layout && typeof safe.layout === 'object' ? safe.layout : {},
    }
    const { figure, thinned } = capFigure(fig)
    let subtitle = c.subtitle
    if (thinned) {
      const lead = (c.subtitle ?? '').trim()
      subtitle = lead ? `${/[.!?]$/.test(lead) ? lead : `${lead}.`} ${THIN_NOTE}` : THIN_NOTE
    }
    return { ...c, origin, figure, subtitle }
  }
  return {
    ...c,
    origin,
    columns: toJsonSafe(c.columns) as typeof c.columns,
    rows: toJsonSafe(c.rows) as typeof c.rows,
  }
}
