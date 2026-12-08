import { createElement, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { LucideIcon } from './icons'
import type { Tone } from './Badge'

/** CSS colour variable behind each tone. */
export const TONE_VAR: Record<Tone, string> = {
  neutral: '--accent', accent: '--accent', gain: '--gain', loss: '--loss', warning: '--warning', up: '--gain', down: '--loss', warn: '--warning', info: '--accent',
}

export interface PlateProps {
  /** The section's full word name; it is the plate's heading. */
  label?: string
  /** Ignored since Wave 13 (no tab icons). Kept so callers compile. */
  icon?: LucideIcon
  /** Heading level of the label (default 2). */
  level?: 2 | 3 | 4
  /** Extra header content next to the label (an InfoTip, a SAMPLE badge). */
  tabExtras?: ReactNode
  /** Ignored since Wave 13. */
  tone?: Tone
  /** `section` (default), `div` or `form`. */
  as?: 'section' | 'div' | 'form'
  onSubmit?: () => void
  ariaLabel?: string
  testId?: string
  className?: string
  /** Classes for the body (padding, grid gap). */
  bodyClassName?: string
  /** Ignored since Wave 13 (no reveal). */
  reveal?: boolean
  /** Ignored. */
  flat?: boolean
  /** Used by ChartCard fullscreen. */
  fullscreen?: boolean
  style?: CSSProperties
  children: ReactNode
}

/**
 * Wave 13: a plain Card (surface, 1 px border, 8 px radius, no shadow). Kept as a compatibility export so views that
 * still import it compile; they move to Card in Wave 13b and 13c deletes this file. `bodyClassName` still styles the body.
 */
export function Plate({
  label, level = 2, tabExtras, as = 'section', onSubmit, ariaLabel, testId, className = '', bodyClassName = '', fullscreen = false, style, children,
}: PlateProps) {
  const H = `h${level}` as 'h2' | 'h3' | 'h4'
  const props: Record<string, unknown> = {
    className: `min-w-0 rounded-lg border border-line bg-surface ${className}`,
    'data-fullscreen': fullscreen || undefined,
    'data-testid': testId,
    'aria-label': ariaLabel ?? label,
    style,
  }
  if (as === 'form') {
    props.onSubmit = (e: FormEvent) => {
      e.preventDefault()
      onSubmit?.()
    }
  }
  return createElement(
    as,
    props,
    label && (
      <div key="head" className="flex items-center gap-1 px-4 pt-4">
        <H className="text-base font-semibold text-ink">{label}</H>
        {tabExtras}
      </div>
    ),
    <div key="body" className={`grid gap-3 p-4 ${label ? 'pt-3' : ''} ${bodyClassName}`}>
      {children}
    </div>,
  )
}
