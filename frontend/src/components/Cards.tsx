import { useContext, useId, type ReactNode } from 'react'
import { GROUP_INFO, VIEW_BY_ID, type ViewGroup, type ViewId } from '../views/meta'
import { plainWords } from '../lib/words'
import { AdviceChip } from './Badge'
import { Card } from './Card'
import { type LucideIcon } from './icons'
import { Icon } from './icons'
import { JumpMenu } from './JumpMenu'
import { SectionLabelledCtx } from './motion/Section'
import { InfoTip } from './Tooltip'

/**
 * Page title block shared by every view (Wave 13): group eyebrow, h1 (`text-lg`), a one line question, the "Research only"
 * chip and any SAMPLE badge passed as `chips`, actions at the right and a "Jump to" menu when the page has sections.
 * Pass `view` to take title, question and group from the registry. Observatory: tiny eyebrow, light display title, research chip as an outlined chip. No wash, no art.
 */
export function PageHeader({
  view, title, question, actions, chips, advice = true, group,
}: {
  /** Fill title, question and group from the view registry (src/views/meta.ts). Explicit props win. */
  view?: ViewId
  title?: string
  question?: ReactNode
  /** Accepted for compatibility; headers no longer show an icon. */
  icon?: LucideIcon
  /** Right aligned controls (buttons). */
  actions?: ReactNode
  /** Extra badges next to the advice chip. Only a SampleBadge belongs here. */
  chips?: ReactNode
  /** Show the "Research only" chip (default true; keep it). */
  advice?: boolean
  /** Eyebrow group (default: the view's group). */
  group?: ViewGroup
}) {
  const meta = view ? VIEW_BY_ID[view] : undefined
  const heading = plainWords(title ?? meta?.title)
  const q = question ?? meta?.question
  const g: ViewGroup = group ?? meta?.group ?? 'Overview'
  const eyebrow = GROUP_INFO[g].label
  return (
    <header data-testid="page-header" className="min-w-0 py-2">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p data-testid="page-eyebrow" className="eyebrow m-0 mb-2">
            {eyebrow}
          </p>
          <h1 className="type-display m-0 text-ink">{heading}</h1>
          {q && <p className="mt-2 max-w-xl text-sm text-ink-2">{q}</p>}
          {(advice || chips) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {advice && <AdviceChip />}
              {chips}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <JumpMenu />
        </div>
      </div>
    </header>
  )
}

/**
 * The form panel: a Card. With `onSubmit` it renders a <form> (Enter in a field submits); otherwise a <section>.
 * Put `FormSection`s inside and the primary action in `actions`.
 */
export function ControlCard({
  title, description, children, actions, onSubmit, ariaLabel, testId,
}: {
  title?: string
  /** Accepted for compatibility; cards no longer show an icon. */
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
  // Inside a labelled Section the page label is the one label above the form: no second heading, the title stays the accessible name.
  const labelled = useContext(SectionLabelledCtx)
  return (
    <Card
      as={onSubmit ? 'form' : 'section'}
      onSubmit={onSubmit}
      title={title && !labelled ? plainWords(title) : undefined}
      ariaLabel={ariaLabel ?? (title ? plainWords(title) : undefined)}
      testId={testId}
      className="grid h-full gap-4"
    >
      {description && <p className="text-sm text-ink-2">{description}</p>}
      <div className="grid min-w-0 gap-4">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">{actions}</div>}
    </Card>
  )
}

/** A titled group of fields inside a ControlCard. Fields flow into as many columns as fit (never overflow). */
export function FormSection({
  title, icon, help, children, min = 170, bare = false,
}: {
  title: string
  icon?: LucideIcon
  /** Plain-English tooltip for the whole group. */
  help?: ReactNode
  children: ReactNode
  /** Minimum column width in px (default 170). */
  min?: number
  /** No visible heading (the page's Section label already names the group); the title stays the accessible name. */
  bare?: boolean
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="grid min-w-0 gap-3">
      {bare && <span id={id} className="sr-only">{title}</span>}
      {!bare && (
        <div className="eyebrow flex items-center gap-2">
          {icon && <Icon icon={icon} size={14} className="text-muted" />}
          <span id={id}>{title}</span>
          {help != null && <InfoTip text={help} label={`About ${title}`} />}
          <span aria-hidden="true" className="ml-1 h-px flex-1 bg-line" />
        </div>
      )}
      <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}
