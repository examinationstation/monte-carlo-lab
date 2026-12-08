import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Tone } from './Badge'
import { TONE_TEXT } from './Badge'

export interface ChartTooltipRow {
  label: string
  /** Already formatted text. */
  value: string
  /** Colour of the 8 px swatch (a token reference such as `var(--accent)`). Only the median and a highlighted path get one. */
  swatch?: string
  tone?: Tone
}

export interface ChartTooltipProps {
  /** Pointer position in px, relative to the container (the positioned parent). */
  x: number
  y: number
  /** For example "Day 126, 14 June 2027". */
  header: string
  rows: ChartTooltipRow[]
  visible: boolean
  /** The positioned element the tooltip lives in; it bounds the tooltip so it flips left near the right edge. */
  containerRef: RefObject<HTMLElement | null>
}

const GAP = 12

/**
 * HTML tooltip for charts (design-system 5.2). 12 px right of the pointer, flipped left near the container edge, never
 * under the pointer. The chart's readout line carries the same text for screen readers, so this one is aria-hidden.
 */
export function ChartTooltip({ x, y, header, rows, visible, containerRef }: ChartTooltipProps) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 224, h: 0, cw: 0, ch: 0 })
  useLayoutEffect(() => {
    if (!visible) return
    const el = box.current
    const c = containerRef.current
    if (!el) return
    const next = { w: el.offsetWidth || 224, h: el.offsetHeight, cw: c?.clientWidth ?? 0, ch: c?.clientHeight ?? 0 }
    setSize((s) => (s.w === next.w && s.h === next.h && s.cw === next.cw && s.ch === next.ch ? s : next))
  }, [visible, x, y, header, rows, containerRef])
  if (!visible) return null
  const flip = size.cw > 0 && x + GAP + size.w > size.cw
  const left = flip ? Math.max(0, x - GAP - size.w) : x + GAP
  const top = size.ch > 0 ? Math.min(Math.max(0, y - size.h / 2), Math.max(0, size.ch - size.h)) : y
  return (
    <div
      ref={box}
      data-testid="chart-tooltip"
      data-flipped={flip}
      aria-hidden="true"
      className="pointer-events-none absolute z-20 w-56 rounded-sm border border-line-strong bg-surface px-3 py-2 text-xs text-ink shadow-(--shadow-pop)"
      style={{ left, top }}
    >
      <div className="mb-1 font-medium text-ink">{header}</div>
      <div className="grid gap-0.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1 text-ink-2">
              {r.swatch && <span aria-hidden="true" className="inline-block size-2 shrink-0 rounded-sm" style={{ background: r.swatch }} />}
              {r.label}
            </span>
            <span className={`num ${r.tone ? TONE_TEXT[r.tone] : 'text-ink'}`}>{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
