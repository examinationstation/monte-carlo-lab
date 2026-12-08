import { RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { fanColors, useThemeTokens } from '../../charts/plotTheme'
import { Button, useReducedMotion } from '../../components'
import { fmtNumber, fmtPct } from '../../lib/format'
import { bandOf, chanceOfGain, gbmPaths, shocks, type Band } from './fan'

export const N_PATHS = 120
export const STEPS = 126
export const START = 100
const TWEEN_MS = 380
/** Inner padding of the canvas in px; the crosshair overlay uses the same value. */
const PAD = 8

interface Frame {
  paths: Float32Array[]
  band: Band
}

type FanColors = ReturnType<typeof fanColors>

const frameOf = (z: Float32Array[], mu: number, sigma: number): Frame => {
  const paths = gbmPaths(z, START, mu, sigma)
  return { paths, band: bandOf(paths) }
}

function lerpArr(a: Float32Array, b: Float32Array, t: number): Float32Array {
  const out = new Float32Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = a[i] + (b[i] - a[i]) * t
  return out
}

/** Draw a frame. Colours are the fan tokens (path grey, accent bands at the band alphas, accent median), so both themes work. */
function draw(canvas: HTMLCanvasElement, f: Frame, yMin: number, yMax: number, c: FanColors): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
  const w = canvas.clientWidth || 640
  const h = canvas.clientHeight || 280
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const pad = PAD
  const x = (i: number) => pad + (i / STEPS) * (w - 2 * pad)
  // Log scale: equal percentage moves take equal height, so the fan fills the frame symmetrically.
  const lo = Math.log(yMin)
  const span = Math.log(yMax) - lo
  const y = (v: number) => h - pad - ((Math.log(Math.max(v, 1e-6)) - lo) / span) * (h - 2 * pad)
  const line = (arr: ArrayLike<number>) => {
    ctx.beginPath()
    for (let i = 0; i <= STEPS; i++) { if (i) ctx.lineTo(x(i), y(arr[i])); else ctx.moveTo(x(i), y(arr[i])) }
    ctx.stroke()
  }

  // start price guide
  ctx.strokeStyle = c.start
  ctx.lineWidth = 1
  ctx.setLineDash([4, 5])
  ctx.beginPath()
  ctx.moveTo(x(0), y(START))
  ctx.lineTo(x(STEPS), y(START))
  ctx.stroke()
  ctx.setLineDash([])

  // path fan, faint
  ctx.strokeStyle = c.path
  ctx.lineWidth = 1
  for (const p of f.paths) line(p)

  // 5th to 95th band and its two edges
  ctx.fillStyle = c.outer
  ctx.beginPath()
  for (let i = 0; i <= STEPS; i++) ctx.lineTo(x(i), y(f.band.p95[i]))
  for (let i = STEPS; i >= 0; i--) ctx.lineTo(x(i), y(f.band.p05[i]))
  ctx.closePath()
  ctx.fill()
  ctx.fill() // a second pass doubles the band alpha so the fan has presence at hero size
  ctx.strokeStyle = c.inner
  ctx.lineWidth = 1.5
  line(f.band.p05)
  line(f.band.p95)

  // median
  ctx.strokeStyle = c.median
  ctx.lineWidth = 2.5
  line(f.band.p50)
}

/** Fixed vertical range so the sliders visibly move the fan instead of rescaling it away. */
const Y_MIN = 50
const Y_MAX = 200

/** Drift as full words: "5%", or "minus 5%" below zero (no dash characters in visible text). */
export function driftText(v: number): string {
  const pct = Math.round(Math.abs(v) * 100)
  return `${v < 0 && pct > 0 ? 'minus ' : ''}${pct}%`
}

function Slider({ id, label, min, max, step, value, onChange, format }: {
  id: string; label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; format: (v: number) => string
}) {
  return (
    <label htmlFor={id} className="grid min-w-0 gap-1 text-sm">
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        <output htmlFor={id} className="num text-ink-2">{format(value)}</output>
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
        style={{ accentColor: 'var(--accent)' }}
      />
    </label>
  )
}

/** The Welcome illustration: a canvas fan with volatility and drift sliders, a New paths button, the median and the 5th to 95th band. */
export function FanIllustration() {
  const reduced = useReducedMotion()
  const [vol, setVol] = useState(0.25)
  const [drift, setDrift] = useState(0.08)
  const [seed, setSeed] = useState(2026)
  const tokens = useThemeTokens()
  const colors = useMemo(() => fanColors(tokens), [tokens])
  const colorsRef = useRef(colors)
  colorsRef.current = colors
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const shown = useRef<Frame | null>(null)
  const raf = useRef(0)

  const z = useMemo(() => shocks(N_PATHS, STEPS, seed), [seed])
  const target = useMemo(() => frameOf(z, drift, vol), [z, drift, vol])
  const gain = useMemo(() => chanceOfGain(target.paths), [target])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    cancelAnimationFrame(raf.current)
    const from = shown.current
    if (reduced || !from || typeof requestAnimationFrame === 'undefined') {
      shown.current = target
      draw(canvas, target, Y_MIN, Y_MAX, colorsRef.current)
      return
    }
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / TWEEN_MS)
      const e = 1 - Math.pow(1 - k, 3)
      const f: Frame = k >= 1
        ? target
        : {
            paths: target.paths.map((p, i) => lerpArr(from.paths[i], p, e)),
            band: { p05: lerpArr(from.band.p05, target.band.p05, e), p50: lerpArr(from.band.p50, target.band.p50, e), p95: lerpArr(from.band.p95, target.band.p95, e) },
          }
      shown.current = f
      draw(canvas, f, Y_MIN, Y_MAX, colorsRef.current)
      if (k < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf.current)
  }, [target, reduced])

  // Redraw on resize and when the theme tokens change.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const redraw = () => {
      if (shown.current) draw(canvas, shown.current, Y_MIN, Y_MAX, colorsRef.current)
    }
    redraw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(redraw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [colors])

  const [hover, setHover] = useState<{ step: number; kbd: boolean } | null>(null)
  const readout = hover ? { p05: target.band.p05[hover.step], p50: target.band.p50[hover.step], p95: target.band.p95[hover.step] } : null
  const k = hover ? hover.step / STEPS : 0
  const yPos = (v: number) => (Math.log(Math.min(Y_MAX, Math.max(Y_MIN, v))) - Math.log(Y_MIN)) / (Math.log(Y_MAX) - Math.log(Y_MIN))
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const frac = (e.clientX - rect.left - PAD) / Math.max(1, rect.width - 2 * PAD)
    setHover({ step: Math.round(Math.min(1, Math.max(0, frac)) * STEPS), kbd: false })
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const cur = hover?.step ?? Math.round(STEPS / 2)
    const big = e.shiftKey ? 10 : 1
    let next: number | null = null
    if (e.key === 'ArrowRight') next = Math.min(STEPS, cur + big)
    else if (e.key === 'ArrowLeft') next = Math.max(0, cur - big)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = STEPS
    else if (e.key === 'Escape') {
      setHover(null)
      return
    }
    if (next == null) return
    e.preventDefault()
    setHover({ step: next, kbd: true })
  }

  return (
    <div data-testid="intro-fan" className="grid min-w-0 gap-4">
      <div
        data-testid="intro-fan-stage"
        role="group"
        tabIndex={0}
        aria-label="Illustration of simulated price paths. Use the left and right arrow keys to read values at a step."
        className="relative h-[260px] w-full min-w-0 touch-pan-y rounded-md border border-line bg-surface-2 md:h-[360px]"
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHover((h) => (h?.kbd ? h : null))}
        onBlur={() => setHover(null)}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvasRef} role="img" aria-label="Illustration of simulated price paths with a median line and a shaded range" className="block h-full w-full rounded-md" />
        {readout && (
          <>
            <div
              aria-hidden="true"
              data-testid="intro-crosshair"
              className="pointer-events-none absolute bottom-2 top-2 w-px bg-ink-2"
              style={{ left: `calc(${PAD}px + (100% - ${2 * PAD}px) * ${k})` }}
            />
            {[readout.p05, readout.p50, readout.p95].map((v, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-accent"
                style={{ left: `calc(${PAD}px + (100% - ${2 * PAD}px) * ${k})`, bottom: `calc(${PAD}px + (100% - ${2 * PAD}px) * ${yPos(v)})` }}
              />
            ))}
            <div
              data-testid="intro-readout"
              aria-live={hover?.kbd ? 'polite' : 'off'}
              className="num pointer-events-none absolute left-2 top-2 grid gap-0.5 rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink"
              style={{ boxShadow: 'var(--shadow-2)' }}
            >
              <span className="text-ink-2">Illustration, day {hover?.step} of {STEPS}</span>
              <span>95th percentile {fmtNumber(readout.p95, { dp: 1 })}</span>
              <span>Median {fmtNumber(readout.p50, { dp: 1 })}</span>
              <span>5th percentile {fmtNumber(readout.p05, { dp: 1 })}</span>
            </div>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2">
        <span data-testid="intro-illustration-note" className="font-medium text-ink">Illustration, not market data</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-accent" />Median</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm border border-accent bg-accent-soft" />Middle 90 percent</span>
        <span data-testid="intro-gain" className="num">Chance of a gain {fmtPct(gain, { dp: 0 })}</span>
      </div>
      <div className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <Slider id="intro-vol" label="Volatility" min={0.05} max={0.8} step={0.01} value={vol} onChange={setVol} format={(v) => fmtPct(v, { dp: 0 })} />
        <Slider id="intro-drift" label="Drift" min={-0.2} max={0.4} step={0.01} value={drift} onChange={setDrift} format={driftText} />
        <Button variant="secondary" icon={RefreshCw} onClick={() => setSeed((s) => s + 1)}>New paths</Button>
      </div>
    </div>
  )
}
