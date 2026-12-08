/** Logo mark: a monochrome fan of three paths leaving one point. Decorative (aria-hidden). */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" className="text-ink">
      <path d="M4 18 C9 18 11 12 20 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <path d="M4 18 C10 18 14 17 20 13" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" opacity="0.6" />
      <path d="M4 18 C9 17 12 9 15 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" opacity="0.4" />
      <circle cx="4" cy="18" r="2" fill="currentColor" />
    </svg>
  )
}

/** Monochrome mark plus the plain wordmark "Omega Lab". With `compact` only the mark shows. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      {!compact && <span className="text-sm font-semibold text-ink">Omega Lab</span>}
    </span>
  )
}
