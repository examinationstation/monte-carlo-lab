import { RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, useReducedMotion } from '../../components'
import { bandOf, chanceOfGain, gbmPaths, shocks, type Band } from './fan'

export const N_PATHS = 120
export const STEPS = 126
export const START = 100
const TWEEN_MS = 380

interface Frame {
  paths: Float32Array[]
  band: Band
}

const frameOf = (z: Float32Array[], mu: number, sigma: number): Frame => {
  const paths = gbmPaths(z, START, mu, sigma)
  return { paths, band: bandOf(paths) }
}

function lerpArr(a: Float32Array, b: Float32Array, t: number): Float32Array {
  const out = new Float32Array(b.length)
  for (let i = 0; i < b.length; i++) out[i] = a[i] + (b[i] - a[i]) * t
  return out
}

const css = (name: string, fallback: string) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return v || fallback
}

/** Draw a frame. Colours come from CSS variables, so both themes work. */
function draw(canvas: HTMLCanvasElement, f: Frame, yMin: number, yMax: number): void {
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
  const pad = 8
  const x = (i: number) => pad + (i / STEPS) * (w - 2 * pad)
  // Log scale: equal percentage moves take equal height, so the fan fills the frame symmetrically.
  const lo = Math.log(yMin)
  const span = Math.log(yMax) - lo
  const y = (v: number) => h - pad - ((Math.log(Math.max(v, 1e-6)) - lo) / span) * (h - 2 * pad)
  const accent = css('--accent', '#8b8cff')
  const dim = css('--text-dim', '#a3acbf')
  const border = css('--border-strong', 'rgba(255,255,255,0.16)')

  // start price guide
  ctx.strokeStyle = border
  ctx.lineWidth = 1
  ctx.setLineDash([4, 5])
  ctx.beginPath()
  ctx.moveTo(x(0), y(START))
  ctx.lineTo(x(STEPS), y(START))
  ctx.stroke()
  ctx.setLineDash([])

  // path fan, faint
  ctx.globalAlpha = 0.16
  ctx.strokeStyle = dim
  ctx.lineWidth = 1
  for (const p of f.paths) {
    ctx.beginPath()
    for (let i = 0; i <= STEPS; i++) { if (i) ctx.lineTo(x(i), y(p[i])); else ctx.moveTo(x(i), y(p[i])) }
    ctx.stroke()
  }

  // 5th to 95th band
  ctx.globalAlpha = 0.18
  ctx.fillStyle = accent
  ctx.beginPath()
  for (let i = 0; i <= STEPS; i++) ctx.lineTo(x(i), y(f.band.p95[i]))
  for (let i = STEPS; i >= 0; i--) ctx.lineTo(x(i), y(f.band.p05[i]))
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = 0.55
  ctx.strokeStyle = accent
  ctx.lineWidth = 1
  for (const arr of [f.band.p05, f.band.p95]) {
    ctx.beginPath()
    for (let i = 0; i <= STEPS; i++) { if (i) ctx.lineTo(x(i), y(arr[i])); else ctx.moveTo(x(i), y(arr[i])) }
    ctx.stroke()
  }

  // median
  ctx.globalAlpha = 1
  ctx.strokeStyle = accent
  ctx.lineWidth = 2.5
  ctx.beginPath()
  for (let i = 0; i <= STEPS; i++) { if (i) ctx.lineTo(x(i), y(f.band.p50[i])); else ctx.moveTo(x(i), y(f.band.p50[i])) }
  ctx.stroke()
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
        <output htmlFor={id} className="tabular-nums text-text-dim">{format(value)}</output>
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
      draw(canvas, target, Y_MIN, Y_MAX)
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
      draw(canvas, f, Y_MIN, Y_MAX)
      if (k < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf.current)
  }, [target, reduced])

  // Redraw on resize and on a theme change (colours come from CSS variables).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const redraw = () => {
      if (shown.current) draw(canvas, shown.current, Y_MIN, Y_MAX)
    }
    let ro: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(redraw)
      ro.observe(canvas)
    }
    let mo: MutationObserver | undefined
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(redraw)
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    }
    return () => {
      ro?.disconnect()
      mo?.disconnect()
    }
  }, [])

  return (
    <div data-testid="intro-fan" className="grid min-w-0 gap-4">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Illustration of simulated price paths with a median line and a shaded range"
        className="h-56 w-full rounded-xl sm:h-72"
        style={{ background: 'var(--field-bg)' }}
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-text-dim">
        <span data-testid="intro-illustration-note" className="font-medium text-text">Illustration, not market data</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 rounded" style={{ background: 'var(--accent)' }} />Median</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: 'var(--accent)', opacity: 0.25 }} />Middle 90 percent</span>
        <span data-testid="intro-gain" className="tabular-nums">Chance of a gain {Math.round(gain * 100)}%</span>
      </div>
      <div className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
        <Slider id="intro-vol" label="Volatility" min={0.05} max={0.8} step={0.01} value={vol} onChange={setVol} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider id="intro-drift" label="Drift" min={-0.2} max={0.4} step={0.01} value={drift} onChange={setDrift} format={driftText} />
        <Button variant="secondary" icon={RefreshCw} className="press" onClick={() => setSeed((s) => s + 1)}>New paths</Button>
      </div>
    </div>
  )
}
