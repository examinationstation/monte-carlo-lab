import { useId, useMemo } from 'react'
import { hashString } from '../../gallery/internal/normalise'

/** Cool colour triples for the decorative covers, taken from the theme tokens (indigo, violet, sky and mint). */
const PAIRS: [string, string, string][] = [
  ['var(--accent-1)', 'var(--accent-2)', 'var(--accent-3)'],
  ['var(--accent-2)', 'var(--accent-1)', 'var(--c5)'],
  ['var(--accent-3)', 'var(--accent-1)', 'var(--accent-2)'],
  ['var(--accent-1)', 'var(--accent-3)', 'var(--c3)'],
  ['var(--accent-2)', 'var(--accent-3)', 'var(--accent-1)'],
  ['var(--c3)', 'var(--accent-1)', 'var(--accent-2)'],
]

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Decorative cover art, seeded by the item key. It never draws numbers, axes or anything that looks like data. */
export function Cover({ seed, is3d }: { seed: string; is3d?: boolean }) {
  const uid = useId().replace(/:/g, '')
  const art = useMemo(() => {
    const r = rng(parseInt(hashString(seed).slice(0, 7), 36) || 1)
    const pair = PAIRS[Math.floor(r() * PAIRS.length)]
    const blobs = Array.from({ length: 3 }, (_, i) => ({ x: 60 + r() * 360, y: 30 + r() * 240, r: 90 + r() * 110, c: pair[i % 3] }))
    const ridges = Array.from({ length: 4 }, (_, i) => {
      const base = 120 + i * 42
      const pts = Array.from({ length: 7 }, (_, k) => [k * 80, base + (r() - 0.5) * 70] as const)
      let d = `M ${pts[0][0]} ${pts[0][1]}`
      for (let k = 1; k < pts.length; k++) {
        const [px, py] = pts[k - 1]
        const [x, y] = pts[k]
        d += ` C ${px + 40} ${py}, ${x - 40} ${y}, ${x} ${y}`
      }
      return { d, o: 0.16 + i * 0.07 }
    })
    return { pair, blobs, ridges }
  }, [seed])
  return (
    <>
      {is3d && <span className="gx-mark">3D</span>}
      <svg viewBox="0 0 480 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" data-testid="gallery-cover">
        <defs>
          <linearGradient id={`${uid}g`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: art.pair[0] }} />
            <stop offset="0.55" style={{ stopColor: art.pair[1] }} />
            <stop offset="1" style={{ stopColor: art.pair[2] }} />
          </linearGradient>
          <filter id={`${uid}b`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="26" />
          </filter>
        </defs>
        <rect width="480" height="300" fill={`url(#${uid}g)`} />
        <g filter={`url(#${uid}b)`} opacity="0.7">
          {art.blobs.map((b, i) => (
            <circle key={i} cx={b.x} cy={b.y} r={b.r} style={{ fill: b.c }} />
          ))}
        </g>
        {art.ridges.map((p, i) => (
          <g key={i}>
            <path d={`${p.d} L 480 300 L 0 300 Z`} fill="#0b0f24" opacity={p.o * 0.9} />
            <path d={p.d} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth="1.4" />
          </g>
        ))}
        {is3d &&
          Array.from({ length: 6 }, (_, i) => (
            <path key={`m${i}`} d={`M 40 ${190 + i * 14} Q 240 ${120 + i * 10} 440 ${190 + i * 14}`} fill="none" stroke="#fff" strokeOpacity="0.22" />
          ))}
      </svg>
    </>
  )
}
