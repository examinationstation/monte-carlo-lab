import { useEffect, useMemo, useRef } from 'react'
import { subscribeScroll, scrollState } from '../motion/scroll'
import { fbm, hashString, mulberry32 } from './noise'

const W = 800
const H = 220

export interface HeroArtSpec {
  /** Filled ridges (back to front). */
  ridges: { d: string; fill: number; tone: 1 | 2 }[]
  /** Thin contour lines. */
  lines: { d: string; tone: 1 | 2; o: number }[]
  /** Soft dots. */
  dots: { x: number; y: number; r: number; o: number }[]
}

/** Deterministic artwork geometry for a seed (the view id). Same seed, same picture. Pure, so it is unit-testable. */
export function heroArtSpec(seed: string): HeroArtSpec {
  const hs = hashString(seed)
  const rnd = mulberry32(hs)
  const ph = rnd() * 40
  const path = (base: number, amp: number, freq: number, phase: number, s: number) => {
    const pts: string[] = []
    const n = 40
    for (let i = 0; i <= n; i++) {
      const x = (i / n) * W
      const y = base + (fbm(i * freq + phase, s * 3.7, hs & 0xffff) - 0.5) * 2 * amp
      pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`)
    }
    return pts.join(' ')
  }
  const ridges = Array.from({ length: 3 }, (_, k) => ({
    d: `${path(H * (0.5 + k * 0.17), 34 - k * 6, 0.17 + k * 0.03, ph + k * 9, k)} L${W} ${H} L0 ${H} Z`,
    fill: 0.1 + k * 0.05,
    tone: (k % 2 === 0 ? 1 : 2) as 1 | 2,
  }))
  const lines = Array.from({ length: 9 }, (_, k) => ({
    d: path(H * 0.12 + k * 15, 18 + (k % 3) * 4, 0.12, ph + 3 + k * 1.3, 10 + k * 0.4),
    tone: (k % 2 === 0 ? 1 : 2) as 1 | 2,
    o: 0.18 + 0.2 * rnd(),
  }))
  const dots = Array.from({ length: 14 }, () => ({ x: rnd() * W, y: rnd() * H * 0.8, r: 1 + rnd() * 2.4, o: 0.2 + rnd() * 0.25 }))
  return { ridges, lines, dots }
}

/**
 * Decorative artwork behind a page title: layered ridges, contour lines and dots, deterministic by `seed`, with a
 * slight scroll parallax. Purely decorative: `aria-hidden`, no text, no numbers. The strongest stroke alpha stays
 * under `--art-max` and `.hero-scrim` (rendered by PageHeader above this) keeps the title text AA.
 */
/** The layered ridges, contours and dots. `k` scales the stroke/fill alphas (the boosted right-hand layer uses k > 1). */
function Layers({ spec, gid, k }: { spec: HeroArtSpec; gid: string; k: number }) {
  const c = (v: number) => Math.min(1, v * k)
  return (
    <>
      {spec.ridges.map((r, i) => (
        <path key={`r${i}`} d={r.d} fill={`url(#${gid}-${r.tone})`} fillOpacity={c(r.fill)} />
      ))}
      {spec.lines.map((l, i) => (
        <path key={`l${i}`} d={l.d} fill="none" stroke={`url(#${gid}-${l.tone})`} strokeOpacity={c(l.o)} strokeWidth={k > 1 ? 1.6 : 1.1} />
      ))}
      {spec.dots.map((d, i) => (
        <circle key={`d${i}`} cx={d.x} cy={d.y} r={d.r * (k > 1 ? 1.4 : 1)} fill="var(--accent-1)" fillOpacity={c(d.o)} />
      ))}
    </>
  )
}

/**
 * Decorative artwork behind a page title: layered ridges, contour lines and dots, deterministic by `seed`, with a
 * slight scroll parallax. Purely decorative: `aria-hidden`, no text, no numbers.
 * Two layers: a faint full-width base (alpha capped by `--art-max`, under the `.hero-scrim` that keeps the title AA)
 * and a rich "boost" (glow, bright contours) masked to the area right of the 42rem text zone, so it never sits under text.
 */
export function HeroArt({ seed }: { seed: string }) {
  const spec = useMemo(() => heroArtSpec(seed), [seed])
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = () => ref.current?.style.setProperty('--art-y', String(Math.round(scrollState.y)))
    f()
    return subscribeScroll(f)
  }, [])
  const gid = `ha-${hashString(seed).toString(36)}`
  const defs = (
    <defs>
      <linearGradient id={`${gid}-1`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="var(--accent-1)" />
        <stop offset="1" stopColor="var(--accent-2)" />
      </linearGradient>
      <linearGradient id={`${gid}-2`} x1="1" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--accent-2)" />
        <stop offset="1" stopColor="var(--accent-1)" />
      </linearGradient>
    </defs>
  )
  const svg = (k: number, blur = 0) => (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full" focusable="false" style={blur ? { filter: `blur(${blur}px)` } : undefined}>
      {defs}
      <Layers spec={spec} gid={gid} k={k} />
    </svg>
  )
  return (
    <div ref={ref} aria-hidden="true" data-testid="hero-art" data-seed={seed} className="hero-art pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0" style={{ opacity: 'var(--art-max)' }}>
        {svg(1)}
      </div>
      <div className="hero-boost absolute inset-0" data-testid="hero-boost">
        <div className="hero-glow absolute inset-0 opacity-70" />
        {svg(2.4, 5)}
        {svg(2.6)}
      </div>
    </div>
  )
}
