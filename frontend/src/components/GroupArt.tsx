import { useId } from 'react'
import { hashString, mulberry32 } from './backdrop/noise'
import { paletteForGroup, rgba, type Palette } from './backdrop/hues'
import type { ViewGroup } from '../views/meta'

/**
 * One art scene per nav group, in the group's colours. Decorative only (aria-hidden): no axes, labels or numbers.
 * The mega menu previews, the page header bands and Home's journey cards all use it.
 *  Overview: a sun over layered dunes. Simulate: a fan of paths. Predict: widening forecast bands with dots.
 *  Strategy: a staircase of candles. Workspace: stacked glass tiles.
 */
export function GroupArt({ group, className = '', seed = group, testId = 'group-art' }: { group: ViewGroup; className?: string; seed?: string; testId?: string }) {
  const uid = useId().replace(/:/g, '')
  const pal = paletteForGroup(group)
  const r = mulberry32(hashString(`${group}:${seed}`))
  const [a, b, c] = pal
  const grad = (id: string, from: Palette[number], to: Palette[number], a0 = 0.9, a1 = 0.1) => (
    <linearGradient id={`${uid}-${id}`} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={rgba(from, a0)} />
      <stop offset="1" stopColor={rgba(to, a1)} />
    </linearGradient>
  )
  const w = 480
  const h = 220
  let scene: React.ReactNode
  if (group === 'Simulate') {
    const paths = Array.from({ length: 13 }, (_, i) => {
      const k = (i - 6) / 6
      const y1 = 120 + k * 90 + (r() - 0.5) * 18
      const y2 = 120 + k * 40 + (r() - 0.5) * 24
      return { d: `M40 120 C150 ${120 + k * 6}, 250 ${y2}, 330 ${y1 * 0.6 + 120 * 0.4} S 430 ${y1}, 460 ${y1}`, o: 0.25 + 0.55 * (1 - Math.abs(k)) }
    })
    scene = (
      <>
        <defs>{grad('p', a, c)}</defs>
        <ellipse cx="300" cy="120" rx="170" ry="80" fill={rgba(a, 0.16)} />
        {paths.map((p, i) => (
          <path key={i} d={p.d} fill="none" stroke={`url(#${uid}-p)`} strokeWidth={i === 6 ? 3.4 : 1.6} strokeLinecap="round" opacity={p.o} />
        ))}
        <circle cx="40" cy="120" r="7" fill={rgba(a, 1)} />
        <circle cx="40" cy="120" r="15" fill="none" stroke={rgba(a, 0.45)} />
      </>
    )
  } else if (group === 'Predict') {
    scene = (
      <>
        <defs>{grad('b1', a, b, 0.5, 0.05)}{grad('b2', b, c, 0.55, 0.05)}</defs>
        <path d="M30 128 L200 112 C300 100 380 70 462 28 L462 202 C380 160 300 146 200 140 L30 134 Z" fill={`url(#${uid}-b1)`} />
        <path d="M30 128 L200 120 C300 112 380 98 462 80 L462 150 C380 140 300 136 200 130 L30 131 Z" fill={`url(#${uid}-b2)`} />
        <path d="M30 131 C150 124 250 120 340 108 S430 96 462 92" fill="none" stroke={rgba(c, 0.95)} strokeWidth="3" strokeLinecap="round" />
        {Array.from({ length: 9 }, (_, i) => (
          <circle key={i} cx={50 + i * 46} cy={134 - i * 3.2 + (r() - 0.5) * 22} r={3 + r() * 2.4} fill={rgba(i % 2 ? b : a, 0.9)} />
        ))}
      </>
    )
  } else if (group === 'Strategy') {
    const bars = Array.from({ length: 11 }, (_, i) => {
      const base = 170 - i * 9 - r() * 14
      const hh = 26 + r() * 54
      return { x: 44 + i * 38, y: base - hh, hh, up: r() > 0.3 }
    })
    scene = (
      <>
        <defs>{grad('s', a, c, 0.95, 0.4)}</defs>
        {bars.map((bar, i) => (
          <g key={i}>
            <line x1={bar.x + 9} x2={bar.x + 9} y1={bar.y - 14} y2={bar.y + bar.hh + 12} stroke={rgba(bar.up ? a : b, 0.55)} strokeWidth="2" />
            <rect x={bar.x} y={bar.y} width="18" height={bar.hh} rx="5" fill={bar.up ? `url(#${uid}-s)` : rgba(b, 0.7)} />
          </g>
        ))}
        <path d="M44 178 L120 150 L200 156 L280 108 L360 96 L460 50" fill="none" stroke={rgba(c, 0.95)} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    )
  } else if (group === 'Workspace') {
    scene = (
      <>
        <defs>{grad('w', a, c, 0.55, 0.12)}</defs>
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(${250 + i * 22} ${150 - i * 30}) skewX(-28)`}>
            <rect x="-90" y="0" width="190" height="52" rx="12" fill={`url(#${uid}-w)`} stroke={rgba(i % 2 ? b : a, 0.7)} strokeWidth="1.5" />
            <rect x="-76" y="14" width={90 - i * 12} height="6" rx="3" fill={rgba(c, 0.8)} />
            <rect x="-76" y="28" width={130 - i * 14} height="6" rx="3" fill={rgba(c, 0.4)} />
          </g>
        ))}
      </>
    )
  } else {
    scene = (
      <>
        <defs>
          <radialGradient id={`${uid}-sun`}>
            <stop offset="0" stopColor={rgba(a, 1)} />
            <stop offset="0.55" stopColor={rgba(b, 0.7)} />
            <stop offset="1" stopColor={rgba(b, 0)} />
          </radialGradient>
          {grad('d1', c, b, 0.55, 0.1)}
          {grad('d2', b, a, 0.6, 0.1)}
        </defs>
        <circle cx="330" cy="104" r="96" fill={`url(#${uid}-sun)`} />
        <path d="M0 170 C90 120 170 150 260 128 S400 120 480 150 L480 220 L0 220 Z" fill={`url(#${uid}-d1)`} />
        <path d="M0 192 C100 160 200 190 300 164 S420 168 480 184 L480 220 L0 220 Z" fill={`url(#${uid}-d2)`} />
      </>
    )
  }
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="xMaxYMid slice"
      className={className}
      aria-hidden="true"
      focusable="false"
      data-testid={testId}
      data-group={group}
    >
      {scene}
    </svg>
  )
}
