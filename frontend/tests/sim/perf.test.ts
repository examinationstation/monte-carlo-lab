import { expect, test } from 'vitest'
import { buildFanFigure, datesToMs, drawIndices } from '../../src/charts/sim'
import { PATHS_CLOUD_POINTS, PATHS_DRAWN_MAX } from '../../src/charts/sim/fanFigure'
import { readThemeTokens } from '../../src/charts/plotTheme'

/** 500 display paths by 2,521 steps (a 10 year horizon): about 1.26 million points. */
const PATHS = 500
const STEPS = 2521

function bigInput() {
  const start = Date.UTC(2026, 0, 1)
  const futureDates = Array.from({ length: STEPS }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10))
  let seed = 7
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const paths = Array.from({ length: PATHS }, () => {
    const p = new Array<number>(STEPS)
    let v = 100
    for (let t = 0; t < STEPS; t++) {
      p[t] = v
      v *= 1 + (rnd() - 0.5) * 0.02
    }
    return p
  })
  const col = (m: number) => futureDates.map((_, i) => 100 * Math.exp(m * Math.sqrt(i / 252) * 0.2 + 0.0004 * i))
  const quantiles = { p01: col(-2.3), p05: col(-1.64), p25: col(-0.67), p50: col(0), p75: col(0.67), p95: col(1.64), p99: col(2.3) }
  return { futureDates, quantiles, paths, S0: 100 }
}

test('building the Paths figure for 500 paths by 2521 steps takes under 50 ms and draws at most about 1000 points per path (median of 5 runs after one warm up)', () => {
  const input = bigInput()
  const tokens = readThemeTokens()
  const ms = datesToMs(input.futureDates)
  const run = () => {
    const t0 = performance.now()
    const fig = buildFanFigure(input, { webgl: true, tokens, mode: 'paths', ms })
    const dt = performance.now() - t0
    // keep the work observable so it cannot be optimised away
    // The cloud draws at most PATHS_DRAWN_MAX paths of PATHS_CLOUD_POINTS points each.
    const drawn = Math.min(PATHS, PATHS_DRAWN_MAX)
    expect(fig.data[fig.geometry.pathTrace].x).toHaveLength(drawn * drawIndices(STEPS, PATHS_CLOUD_POINTS).length + drawn - 1)
    return dt
  }
  run() // warm up
  const times = Array.from({ length: 5 }, run).sort((a, b) => a - b)
  const median = times[2]
  process.stdout.write(`PERF paths figure ${PATHS}x${STEPS}: median ${median.toFixed(1)} ms (runs ${times.map((t) => t.toFixed(1)).join(', ')})\n`)
  expect(median).toBeLessThan(50)
})

test('Paths figure with a selection and with a compare overlay stays under 60 ms (median of 5 runs)', () => {
  const input = bigInput()
  const tokens = readThemeTokens()
  const ms = datesToMs(input.futureDates)
  const selected = Array.from({ length: 80 }, (_, i) => i * 3)
  const compare = { label: 'Saved', futureDates: input.futureDates, p05: input.quantiles.p05, p50: input.quantiles.p50, p95: input.quantiles.p95, scaled: false }
  for (const [name, extra] of [['selected', { selected }], ['compare', { compare }], ['both', { selected, compare }]] as const) {
    const run = () => {
      const t0 = performance.now()
      const fig = buildFanFigure({ ...input, ...extra }, { webgl: true, tokens, mode: 'paths', ms })
      const dt = performance.now() - t0
      expect(fig.data.length).toBeGreaterThan(8)
      return dt
    }
    run()
    const times = Array.from({ length: 5 }, run).sort((a, b) => a - b)
    process.stdout.write(`PERF paths figure ${name}: median ${times[2].toFixed(1)} ms\n`)
    expect(times[2]).toBeLessThan(60)
  }
})
