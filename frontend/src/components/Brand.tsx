/** Logo mark: a four point star (a spark of light over the paths), in the bronze accent. Decorative (aria-hidden). */
export function LogoMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" data-testid="brand-mark" className="shrink-0">
      <path d="M12 1.5 C12.7 8 16 11.3 22.5 12 C16 12.7 12.7 16 12 22.5 C11.3 16 8 12.7 1.5 12 C8 11.3 11.3 8 12 1.5 Z" fill="var(--accent)" />
      <circle cx="12" cy="12" r="1.6" fill="var(--bg)" opacity="0.55" />
    </svg>
  )
}

/** The mark (24 px) plus the wordmark "Omega Lab" at 17 px, light weight, wide tracking. With `compact` only the mark shows. */
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5" data-testid="brand">
      <LogoMark />
      {!compact && <span className="text-lg font-light uppercase tracking-[0.14em] text-ink">Omega Lab</span>}
    </span>
  )
}
