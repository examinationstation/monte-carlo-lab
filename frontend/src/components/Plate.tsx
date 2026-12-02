import { createElement, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Icon, type LucideIcon } from './icons'
import { Reveal } from './motion/Reveal'
import type { Tone } from './Badge'

/** CSS colour variable behind each tone (the tab, the coin and the glow use it). */
export const TONE_VAR: Record<Tone, string> = {
  neutral: '--accent-1', accent: '--accent-1', up: '--up', down: '--down', warn: '--warn', info: '--info',
}

export interface PlateProps {
  /** The section's full-word name, written on the raised label tab. Without it the plate has no tab. */
  label?: string
  /** Icon on the tab (a small glass coin). */
  icon?: LucideIcon
  /** Heading level of the label (default 2). The label IS the plate's heading. */
  level?: 2 | 3 | 4
  /** Extra tab content next to the label (an InfoTip, a SAMPLE badge). */
  tabExtras?: ReactNode
  /** Tab and glow colour. */
  tone?: Tone
  /** `section` (default), `div` or `form`. */
  as?: 'section' | 'div' | 'form'
  onSubmit?: () => void
  ariaLabel?: string
  testId?: string
  className?: string
  /** Classes for the glass face (padding, grid gap). */
  bodyClassName?: string
  /** Reveal on scroll (default true). Turn off where the parent already reveals. */
  reveal?: boolean
  /** No-op since Wave 11 (there is no chamfered corner any more). */
  flat?: boolean
  /** Used by ChartCard fullscreen. */
  fullscreen?: boolean
  style?: CSSProperties
  children: ReactNode
}

/**
 * THE shape of the app: a frosted glass plate (16 px radius, one specular hairline, soft shadows) with a light label tab
 * straddling its top edge. Every titled block (ControlCard, ChartCard, TableCard, page header) is a Plate. Nothing here
 * is a plain bordered rectangle. Wave 11: no chamfered corner and no bevel; `flat` is now a no-op kept for callers.
 */
export function Plate({
  label, icon, level = 2, tabExtras, tone = 'accent', as = 'section', onSubmit, ariaLabel, testId, className = '', bodyClassName = '', reveal = true, flat = false,
  fullscreen = false, style, children,
}: PlateProps) {
  const H = `h${level}` as 'h2' | 'h3' | 'h4'
  const props: Record<string, unknown> = {
    className: `plate-root min-w-0 ${className}`,
    'data-tab': label ? 'tab' : 'none',
    'data-flat': flat || undefined,
    'data-fullscreen': fullscreen || undefined,
    'data-testid': testId,
    'aria-label': ariaLabel ?? label,
    style: { ['--tone' as string]: `var(${TONE_VAR[tone]})`, ...style },
  }
  if (as === 'form') {
    props.onSubmit = (e: FormEvent) => {
      e.preventDefault()
      onSubmit?.()
    }
  }
  const root = createElement(
    as,
    props,
    label && (
      <div key="tab" className="plate-tab">
        {icon && (
          <span className="plate-tab-icon" aria-hidden="true">
            <Icon icon={icon} size={13} />
          </span>
        )}
        <H className="plate-title">{label}</H>
        {tabExtras}
      </div>
    ),
    <div key="face" className={`plate-face glass ${bodyClassName}`}>
      {children}
    </div>,
  )
  return reveal && !fullscreen ? <Reveal className="min-w-0 [&>*]:h-full">{root}</Reveal> : root
}
