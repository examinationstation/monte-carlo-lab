import { createElement, type CSSProperties, type FormEvent, type ReactNode } from 'react'

export interface CardProps {
  title?: ReactNode
  subtitle?: ReactNode
  /** Right aligned header controls. */
  actions?: ReactNode
  children?: ReactNode
  /** Hover border and focus ring (a card that is a target, not a container). */
  interactive?: boolean
  testId?: string
  as?: 'section' | 'div' | 'form' | 'article'
  /** Heading level of the title (default 2). */
  level?: 2 | 3 | 4
  /** Extra header content next to the title (an info tip, a SAMPLE badge). */
  titleExtras?: ReactNode
  ariaLabel?: string
  onSubmit?: () => void
  className?: string
  style?: CSSProperties
  /** Set by ChartCard while it fills the window. */
  fullscreen?: boolean
}

/**
 * The one container of the app: surface, 1 px hairline border, 16 px padding.
 * Header: title (`text-base` 500) behind the bronze `.title-glyph` bar, optional subtitle, actions at the right.
 */
export function Card({
  title, subtitle, actions, children, interactive = false, testId, as = 'section', level = 2, titleExtras, ariaLabel, onSubmit, className = '', style, fullscreen = false,
}: CardProps) {
  const H = `h${level}` as 'h2' | 'h3' | 'h4'
  const hasHeader = title != null || actions != null || titleExtras != null
  const props: Record<string, unknown> = {
    className: `card ${interactive ? 'card-interactive' : ''} min-w-0 ${className}`,
    'data-testid': testId,
    'data-fullscreen': fullscreen || undefined,
    'aria-label': ariaLabel ?? (typeof title === 'string' ? title : undefined),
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
    hasHeader && (
      <div key="head" className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <div className="flex min-w-0 items-center gap-1">
            {title != null && (
              <H className="m-0 min-w-0 truncate whitespace-nowrap text-base font-medium text-ink">
                <span aria-hidden="true" className="title-glyph" />
                {title}
              </H>
            )}
            {titleExtras}
          </div>
          {subtitle != null && <p className="mt-1 text-xs text-muted">{subtitle}</p>}
        </div>
        {actions != null && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>
    ),
    children,
  )
}
