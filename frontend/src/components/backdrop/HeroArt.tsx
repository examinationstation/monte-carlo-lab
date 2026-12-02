import { hashString, mulberry32 } from './noise'

export interface HeroArtSpec {
  /** Hue shift in degrees, deterministic per seed. */
  hue: number
  /** Where the soft light sits, 0 to 100 percent from the left. */
  x: number
}

/** Deterministic wash geometry for a seed (the view id). Same seed, same picture. Pure, so it is unit-testable. */
export function heroArtSpec(seed: string): HeroArtSpec {
  const r = mulberry32(hashString(seed))
  return { hue: Math.round(r() * 40 - 20), x: Math.round(60 + r() * 35) }
}

/**
 * A soft gradient wash behind a title (Wave 11 replaces the Wave 10 ridges, contours and dots with one calm wash).
 * Purely decorative: `aria-hidden`, no text, no numbers. Kept as an export so older callers still compile.
 */
export function HeroArt({ seed }: { seed: string }) {
  const s = heroArtSpec(seed)
  return (
    <div
      aria-hidden="true"
      data-testid="hero-art"
      data-seed={seed}
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        background: `radial-gradient(60% 140% at ${s.x}% 0%, color-mix(in srgb, var(--accent-1) 18%, transparent), transparent 70%)`,
        filter: `hue-rotate(${s.hue}deg)`,
      }}
    />
  )
}
