import { useMemo } from 'react'
import { hashString } from '../../gallery/internal/normalise'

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

/** Placeholder cover for an item without a thumbnail: a few seeded ridge lines in token strokes on the surface. It never draws numbers or axes. */
export function Cover({ seed, is3d }: { seed: string; is3d?: boolean }) {
  const ridges = useMemo(() => {
    const r = rng(parseInt(hashString(seed).slice(0, 7), 36) || 1)
    return Array.from({ length: 4 }, (_, i) => {
      const base = 90 + i * 40
      const pts = Array.from({ length: 7 }, (_, k) => [k * 80, base + (r() - 0.5) * 60] as const)
      let d = `M ${pts[0][0]} ${pts[0][1]}`
      for (let k = 1; k < pts.length; k++) {
        const [px, py] = pts[k - 1]
        const [x, y] = pts[k]
        d += ` C ${px + 40} ${py}, ${x - 40} ${y}, ${x} ${y}`
      }
      return d
    })
  }, [seed])
  return (
    <>
      {is3d && <span className="gx-mark">Old format</span>}
      <svg viewBox="0 0 480 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" data-testid="gallery-cover">
        {ridges.map((d, i) => (
          <path key={i} d={d} fill="none" strokeWidth="1.5" style={{ stroke: i === ridges.length - 1 ? 'var(--accent)' : 'var(--border-strong)' }} />
        ))}
      </svg>
    </>
  )
}
