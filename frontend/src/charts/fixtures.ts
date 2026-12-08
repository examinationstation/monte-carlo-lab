export interface FanProps {
  futureDates: string[]
  quantiles: Record<string, number[]>
  paths: number[][]
  historyDates?: string[]
  historyClose?: number[]
  target?: number | null
  stop?: number | null
  isSample?: boolean
  title?: string
  animate?: boolean
  height?: number
}

/** mulberry32 PRNG: deterministic uniform [0,1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function quantileSorted(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Deterministic GBM sample fan for tests and dev previews. Views must only show it with isSample=true.
 * Paths have length horizon+1, column 0 = S0. Quantiles are empirical over the generated paths.
 */
export function makeSampleFan(nPaths = 300, horizon = 252, seed = 1): Required<
  Pick<FanProps, 'futureDates' | 'quantiles' | 'paths' | 'historyDates' | 'historyClose' | 'target' | 'stop'>
> {
  const rnd = mulberry32(seed)
  const normal = () => {
    const u1 = Math.max(rnd(), 1e-12)
    const u2 = rnd()
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
  }
  const S0 = 100
  const mu = 0.0003
  const sigma = 0.012
  const drift = mu - 0.5 * sigma * sigma

  const paths: number[][] = []
  for (let i = 0; i < nPaths; i++) {
    const p = new Array<number>(horizon + 1)
    p[0] = S0
    for (let t = 1; t <= horizon; t++) p[t] = p[t - 1] * Math.exp(drift + sigma * normal())
    paths.push(p)
  }

  const keys: [string, number][] = [
    ['p01', 0.01], ['p05', 0.05], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p95', 0.95], ['p99', 0.99],
  ]
  const quantiles: Record<string, number[]> = Object.fromEntries(keys.map(([k]) => [k, new Array<number>(horizon + 1)]))
  const col = new Array<number>(nPaths)
  for (let t = 0; t <= horizon; t++) {
    for (let i = 0; i < nPaths; i++) col[i] = paths[i][t]
    const sorted = [...col].sort((a, b) => a - b)
    for (const [k, q] of keys) quantiles[k][t] = quantileSorted(sorted, q)
  }

  // Fixed anchor so output is deterministic: history ends 2024-01-02, one step per calendar day.
  const DAY = 86_400_000
  const t0 = Date.UTC(2024, 0, 2)
  const nHist = 120
  const historyDates: string[] = []
  const historyClose: number[] = []
  let h = S0 * 0.9
  const hist: number[] = []
  for (let i = 0; i < nHist; i++) hist.push(h = h * Math.exp(0.0008 + 0.01 * normal()))
  const scale = S0 / hist[nHist - 1]
  for (let i = 0; i < nHist; i++) {
    historyDates.push(isoDay(t0 - (nHist - 1 - i) * DAY))
    historyClose.push(hist[i] * scale)
  }
  const futureDates = Array.from({ length: horizon + 1 }, (_, i) => isoDay(t0 + i * DAY))

  return {
    futureDates, quantiles, paths, historyDates, historyClose,
    target: quantiles.p95[horizon] * 0.95,
    stop: quantiles.p05[horizon] * 1.05,
  }
}

const QKEYS = ['p01', 'p05', 'p25', 'p50', 'p75', 'p95', 'p99'] as const

/** `bars` daily history points ending 2024-01-02 (one per calendar day), a gentle deterministic wave around `base`. */
export function makeHistoryBars(bars = 500, base = 100): { historyDates: string[]; historyClose: number[] } {
  const DAY = 86_400_000
  const t0 = Date.UTC(2024, 0, 2)
  const historyDates = Array.from({ length: bars }, (_, i) => isoDay(t0 - (bars - 1 - i) * DAY))
  const historyClose = Array.from({ length: bars }, (_, i) => base * (0.9 + 0.1 * (i / Math.max(1, bars - 1)) + 0.02 * Math.sin(i / 9)))
  return { historyDates, historyClose }
}

/** A fan with no display paths (bands only). */
export function makeEmptyPathsFan(horizon = 60) {
  const f = makeSampleFan(40, horizon, 3)
  return { ...f, paths: [] as number[][] }
}

/** A fan with exactly one display path. */
export function makeSinglePathFan(horizon = 60) {
  const f = makeSampleFan(40, horizon, 4)
  return { ...f, paths: [f.paths[0]] }
}

/** sigma 0: every quantile and the one path are the same flat line at 100. */
export function makeFlatFan(horizon = 20) {
  const DAY = 86_400_000
  const t0 = Date.UTC(2024, 0, 2)
  const futureDates = Array.from({ length: horizon + 1 }, (_, i) => isoDay(t0 + i * DAY))
  const flat = futureDates.map(() => 100)
  const quantiles = Object.fromEntries(QKEYS.map((k) => [k, flat.slice()])) as Record<string, number[]>
  return { futureDates, quantiles, paths: [flat.slice()], S0: 100 }
}
