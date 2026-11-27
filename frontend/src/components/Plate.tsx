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
  /** Square off the chamfered corner (default false). */
  flat?: boolean
  /** Used by ChartCard fullscreen. */
  fullscreen?: boolean
  style?: CSSProperties
  children: ReactNode
}

/**
 * THE shape of the app: a thick glass plate with a raised label tab on its top edge, an asymmetric radius (large
 * bottom right, small top left) and one chamfered corner (top right) with its own bevel line. Every titled block
 * (ControlCard, ChartCard, TableCard, page header) is a Plate. Nothing here is a plain bordered rectangle.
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
    <span key="shadow" aria-hidden="true" className="plate-shadow" />,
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
    <span key="cut" aria-hidden="true" className="plate-cut" />,
  )
  return reveal && !fullscreen ? <Reveal className="min-w-0 [&>*]:h-full">{root}</Reveal> : root
}
