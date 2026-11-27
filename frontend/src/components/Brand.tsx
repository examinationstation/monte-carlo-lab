import { useId } from 'react'

/** Logo mark: a fan of simulated paths leaving one point. Decorative (aria-hidden). */
export function LogoMark({ size = 34 }: { size?: number }) {
  const g = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={g} x1="4" y1="34" x2="38" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffb066" />
          <stop offset="1" stopColor="#ff6f8e" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="13" fill="var(--elevated)" stroke="var(--border-strong)" />
      <path d="M3 9 C3 5 5 3 9 3 L22 3 C14 6 8 9 3 17 Z" fill="rgb(255 255 255 / 0.12)" />
      <path d="M8 29 C15 29 17 24 22 21 S31 13 33 9" stroke={`url(#${g})`} strokeWidth="2.6" strokeLinecap="round" />
      <path d="M8 29 C16 29 20 28 24 26 S31 24 33 21" stroke={`url(#${g})`} strokeWidth="2" strokeLinecap="round" opacity="0.65" />
      <path d="M8 29 C14 29 18 20 22 15 S28 9 31 6" stroke={`url(#${g})`} strokeWidth="2" strokeLinecap="round" opacity="0.45" />
      <circle cx="8" cy="29" r="2.6" fill="#ffb066" />
    </svg>
  )
}

/** Logo mark + wordmark (Space Grotesk). */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <LogoMark />
      {!compact && (
        <span className="leading-tight">
          <span className="block font-display text-base font-bold tracking-tight">Omega</span>
          <span className="block text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Monte Carlo Lab</span>
        </span>
      )}
    </span>
  )
}
