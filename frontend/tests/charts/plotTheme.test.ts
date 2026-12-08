import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import {
  categorical, crosshairX, dashFor, divergingScale, fanColors, fullTokens, histColors, hoverLabel, parseColor, plotBaseLayout,
  readThemeTokens, sequentialScale, bandFill, setFillGradientSupport, supportsFillGradient, useThemeVersion,
} from '../../src/charts/plotTheme'

const t = fullTokens({ mode: 'dark' } as never)

test('readThemeTokens falls back to the Plain Ledger dark tokens when no CSS is loaded', () => {
  const r = readThemeTokens()
  expect(r.bg).toBe('#121110')
  expect(r.accent).toBe('#7aa7cf')
  expect(r.text).toBe('#f1efea')
  expect(r.grid).toBe(r.border)
  expect(r.c).toHaveLength(8)
  expect(r.bandAlpha).toEqual({ tail: 0.08, outer: 0.16, inner: 0.38 })
  expect(r.fontSans).toContain('IBM Plex Sans')
  expect(r.fontMono).toContain('IBM Plex Mono')
})

test('plotBaseLayout: transparent, 12 px, y gridlines only, no axis lines, legend off, narrow margins', () => {
  const l = plotBaseLayout(t)
  expect(l.paper_bgcolor).toBe('rgba(0,0,0,0)')
  expect(l.plot_bgcolor).toBe('rgba(0,0,0,0)')
  expect(l.font.size).toBe(12)
  expect(l.xaxis.showgrid).toBe(false)
  expect(l.yaxis.showgrid).toBe(true)
  expect(l.yaxis.gridcolor).toBe(t.grid)
  for (const ax of [l.xaxis, l.yaxis]) {
    expect(ax.showline).toBe(false)
    expect(ax.zeroline).toBe(false)
    expect(ax.nticks).toBe(6)
    expect(ax.tickfont.size).toBe(12)
    expect(ax.tickfont.color).toBe(t.text3)
  }
  expect(l.showlegend).toBe(false)
  expect(l.margin).toEqual({ l: 56, r: 16, t: 16, b: 40 })
  expect(l.colorway).toEqual(t.c)
  expect(l.hoverlabel).toEqual(hoverLabel(t))
})

test('crosshairX is a vertical dotted spike only; hoverLabel is themed', () => {
  const x = crosshairX(t)
  expect(x).toMatchObject({ showspikes: true, spikemode: 'across', spikesnap: 'cursor', spikethickness: 1, spikedash: 'dot', spikecolor: t.borderStrong })
  expect(hoverLabel(t)).toMatchObject({ bgcolor: t.surface, bordercolor: t.borderStrong })
})

test('fanColors: one hue (the accent) at stepped alpha, as rgba strings', () => {
  const f = fanColors(t)
  const a = parseColor(t.accent)!
  for (const k of ['tail', 'outer', 'inner'] as const) {
    const p = parseColor(f[k])!
    expect(p.slice(0, 3)).toEqual(a.slice(0, 3))
  }
  expect(parseColor(f.tail)![3]).toBeCloseTo(0.08, 3)
  expect(parseColor(f.outer)![3]).toBeCloseTo(0.16, 3)
  expect(parseColor(f.inner)![3]).toBeCloseTo(0.38, 3)
  expect(parseColor(f.median)![3]).toBe(1)
  expect(parseColor(f.path)![3]).toBeCloseTo(0.18, 3)
  expect(Object.keys(f).sort()).toEqual(['history', 'inner', 'mean', 'median', 'outer', 'path', 'pathHover', 'start', 'stop', 'tail', 'target'].sort())
})

test('histColors: grey bars, loss below start, gain above target (alphas 0.75, 0.75, 0.80)', () => {
  const h = histColors(t)
  expect(parseColor(h.bar)![3]).toBeCloseTo(0.75, 3)
  expect(parseColor(h.below)![3]).toBeCloseTo(0.75, 3)
  expect(parseColor(h.above)![3]).toBeCloseTo(0.8, 3)
  expect(parseColor(h.below)!.slice(0, 3)).toEqual(parseColor(t.loss)!.slice(0, 3))
  expect(parseColor(h.above)!.slice(0, 3)).toEqual(parseColor(t.gain)!.slice(0, 3))
  expect(Object.keys(h).sort()).toEqual(['above', 'bar', 'below', 'percentile', 'start', 'target'])
})

test('scales: single hue sequential (surface-2 to accent), loss to neutral to accent diverging, no violet', () => {
  const s = sequentialScale(t)
  expect(s[0]).toEqual([0, t.surface2])
  expect(s[s.length - 1]).toEqual([1, t.accent])
  const d = divergingScale(t)
  expect(d.map((x) => x[1])).toEqual([t.loss, t.surface2, t.accent])
  for (const [, col] of [...s, ...d]) {
    const [r, g, b] = parseColor(col)!
    expect(b > g + 20 && r > g + 20, col).toBe(false)
  }
})

test('categorical wraps after eight and dashFor cycles four dashes', () => {
  expect(categorical(t, 0)).toBe(t.c[0])
  expect(categorical(t, 9)).toBe(t.c[1])
  expect([0, 1, 2, 3, 4].map(dashFor)).toEqual(['solid', 'dot', 'dash', 'longdash', 'solid'])
})

afterEach(() => setFillGradientSupport(null))

test('bandFill: flat accent fill at the level alpha, plus a vertical fillgradient that never exceeds that alpha', () => {
  const a = parseColor(t.accent)!
  for (const level of ['tail', 'outer', 'inner'] as const) {
    const alpha = t.bandAlpha[level]
    const f = bandFill(t, level)
    expect(parseColor(f.fillcolor)!.slice(0, 3)).toEqual(a.slice(0, 3))
    expect(parseColor(f.fillcolor)![3]).toBeCloseTo(alpha, 3)
    expect(f.fillgradient?.type).toBe('vertical')
    const stops = f.fillgradient!.colorscale
    expect(stops.map((s) => s[0])).toEqual([0, 1])
    const alphas = stops.map((s) => parseColor(s[1])![3])
    expect(Math.max(...alphas)).toBeLessThanOrEqual(alpha + 0.001)
    expect(Math.min(...alphas)).toBeLessThan(alpha)
    for (const s of stops) expect(parseColor(s[1])!.slice(0, 3)).toEqual(a.slice(0, 3))
  }
})

test('bandFill returns the flat fill only when fillgradient is unsupported', () => {
  setFillGradientSupport(false)
  expect(supportsFillGradient()).toBe(false)
  const f = bandFill(t, 'outer')
  expect(f.fillgradient).toBeUndefined()
  expect(parseColor(f.fillcolor)![3]).toBeCloseTo(0.16, 3)
  setFillGradientSupport(true)
  expect(bandFill(t, 'outer').fillgradient).toBeDefined()
})

test('supportsFillGradient is true for the bundled Plotly when nothing is forced', () => {
  expect(supportsFillGradient()).toBe(true)
})

test('useThemeVersion bumps when data-theme or data-palette changes, and not for other attributes', async () => {
  const { result } = renderHook(() => useThemeVersion())
  const v0 = result.current
  const wait = () => new Promise((r) => setTimeout(r, 0))
  await act(async () => { document.documentElement.setAttribute('data-theme', 'light'); await wait() })
  const v1 = result.current
  expect(v1).toBeGreaterThan(v0)
  await act(async () => { document.documentElement.setAttribute('data-palette', 'linen'); await wait() })
  const v2 = result.current
  expect(v2).toBeGreaterThan(v1)
  await act(async () => { document.documentElement.setAttribute('data-other', 'x'); await wait() })
  expect(result.current).toBe(v2)
  document.documentElement.removeAttribute('data-theme')
  document.documentElement.removeAttribute('data-palette')
  document.documentElement.removeAttribute('data-other')
})
