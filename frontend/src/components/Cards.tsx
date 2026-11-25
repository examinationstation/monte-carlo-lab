import { useId, type FormEvent, type ReactNode } from 'react'
import { VIEW_BY_ID, type ViewId } from '../views/meta'
import { AdviceChip } from './Badge'
import { HeroArt } from './backdrop/HeroArt'
import { Icon, type LucideIcon } from './icons'
import { Reveal } from './motion/Reveal'
import { InfoTip } from './Tooltip'

/**
 * Page title block shared by every view: icon, h1, a one-line plain-English "what this answers", and the
 * "Research only · not investment advice" chip. Pass `view` to take icon/title/question from the registry.
 */
export function PageHeader({
  view, title, question, icon, actions, chips, advice = true,
}: {
  /** Fill icon, title and question from the view registry (src/views/meta.ts). Explicit props win. */
  view?: ViewId
  title?: string
  question?: ReactNode
  icon?: LucideIcon
  /** Right-aligned controls (buttons). */
  actions?: ReactNode
  /** Extra chips/badges next to the advice chip (for example a SampleBadge). */
  chips?: ReactNode
  /** Show the "not investment advice" chip (default true; keep it). */
  advice?: boolean
}) {
  const meta = view ? VIEW_BY_ID[view] : undefined
  const I = icon ?? meta?.icon
  const heading = title ?? meta?.title
  const q = question ?? meta?.question
  return (
    <Reveal>
      <header className="glass relative isolate flex flex-wrap items-start justify-between gap-x-6 gap-y-3 overflow-hidden px-4 py-4 sm:px-6 sm:py-5" data-testid="page-header">
        <HeroArt seed={view ?? heading ?? 'page'} />
        <div aria-hidden="true" data-testid="hero-scrim" className="hero-scrim pointer-events-none absolute inset-0" />
        <div className="text-on-art relative flex min-w-0 items-start gap-4">
          {I && (
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center rounded-2xl text-white shadow-panel"
              style={{ background: 'var(--btn-grad)', boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.3), var(--shadow-1)' }}
            >
              <Icon icon={I} size={24} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{heading}</h1>
            {q && <p className="mt-1 max-w-xl text-sm text-muted sm:text-base">{q}</p>}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {advice && <AdviceChip />}
              {chips}
            </div>
          </div>
        </div>
        {actions && <div className="relative flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    </Reveal>
  )
}

/**
 * The form panel. With `onSubmit` it renders a <form> (Enter in a field submits); otherwise a <section>.
 * Put `FormSection`s inside and the primary action in `actions`.
 */
export function ControlCard({
  title, icon, description, children, actions, onSubmit, ariaLabel, testId,
}: {
  title?: string
  icon?: LucideIcon
  description?: ReactNode
  children: ReactNode
  /** Footer row (Run button, estimate text, reset). */
  actions?: ReactNode
  onSubmit?: () => void
  /** Accessible name; defaults to the title. */
  ariaLabel?: string
  testId?: string
}) {
  const inner = (
    <>
      {(title || description) && (
        <div className="flex items-start gap-3">
          {icon && (
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-hover text-accent" aria-hidden="true">
              <Icon icon={icon} size={18} />
            </span>
          )}
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="text-sm text-muted">{description}</p>}
          </div>
        </div>
      )}
      <div className="grid min-w-0 gap-5">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">{actions}</div>}
    </>
  )
  const cls = 'glass grid min-w-0 gap-5 p-4 sm:p-5'
  const label = ariaLabel ?? title
  return (
    <Reveal className="min-w-0 [&>*]:h-full">
      {onSubmit ? (
        <form
          className={cls}
          aria-label={label}
          data-testid={testId}
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            onSubmit()
          }}
        >
          {inner}
        </form>
      ) : (
        <section className={cls} aria-label={label} data-testid={testId}>
          {inner}
        </section>
      )}
    </Reveal>
  )
}

/** A titled group of fields inside a ControlCard. Fields flow into as many columns as fit (never overflow). */
export function FormSection({
  title, icon, help, children, min = 170,
}: {
  title: string
  icon?: LucideIcon
  /** Plain-English tooltip for the whole group. */
  help?: ReactNode
  children: ReactNode
  /** Minimum column width in px (default 170). */
  min?: number
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="grid min-w-0 gap-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
        {icon && <Icon icon={icon} size={14} className="text-accent" />}
        <span id={id}>{title}</span>
        {help != null && <InfoTip text={help} />}
        <span aria-hidden="true" className="ml-1 h-px flex-1 bg-line" />
      </div>
      <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}
