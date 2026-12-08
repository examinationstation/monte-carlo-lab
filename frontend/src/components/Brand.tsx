/** Logo mark: a fan of three paths leaving one point, with the accent on the main path. Decorative (aria-hidden). */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" data-testid="brand-mark" className="shrink-0">
      <path d="M4 18 C9 18 11 12 20 6" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
      <path d="M4 18 C10 18 14 17 20 13" stroke="var(--text-1)" strokeWidth="1.75" strokeLinecap="round" opacity="0.55" />
      <path d="M4 18 C9 17 12 9 15 4" stroke="var(--text-1)" strokeWidth="1.75" strokeLinecap="round" opacity="0.35" />
      <circle cx="4" cy="18" r="2.25" fill="var(--text-1)" />
    </svg>
  )
}

/** The mark (24 px) plus the wordmark "Omega Lab" at 16 px, weight 600. With `compact` only the mark shows. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2" data-testid="brand">
      <LogoMark />
      {!compact && <span className="text-base font-semibold text-ink">Omega Lab</span>}
    </span>
  )
}
