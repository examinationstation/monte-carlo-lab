import { useContext, useId, type ReactNode } from 'react'
import { GROUP_INFO, VIEW_BY_ID, type ViewGroup, type ViewId } from '../views/meta'
import { plainWords } from '../lib/words'
import { AdviceChip } from './Badge'
import { GroupArt } from './GroupArt'
import { Icon, type LucideIcon } from './icons'
import { JumpMenu } from './JumpMenu'
import { SectionLabelledCtx } from './motion/Section'
import { Plate } from './Plate'
import { InfoTip } from './Tooltip'

/**
 * Page title block shared by every view (Wave 11): a glass plate with a soft wash in the group hue. It carries:
 *  - the group eyebrow above the title (for example "Predict"), a small icon, the h1 and a question of 7 words or fewer;
 *  - the "Research only" pill (the not investment advice notice) and SAMPLE badges passed as `chips`, nothing else;
 *  - a "Jump to" dropdown listing the page's sections (when there are two or more).
 * Pass `view` to take icon, title, question and group from the registry.
 */
export function PageHeader({
  view, title, question, icon, actions, chips, advice = true, group,
}: {
  /** Fill icon, title, question and group from the view registry (src/views/meta.ts). Explicit props win. */
  view?: ViewId
  title?: string
  question?: ReactNode
  icon?: LucideIcon
  /** Right-aligned controls (buttons). */
  actions?: ReactNode
  /** Extra badges next to the advice chip. Since Wave 11 only a SampleBadge belongs here. */
  chips?: ReactNode
  /** Show the "not investment advice" chip (default true; keep it). */
  advice?: boolean
  /** Eyebrow group (default: the view's group). */
  group?: ViewGroup
}) {
  const meta = view ? VIEW_BY_ID[view] : undefined
  const I = icon ?? meta?.icon
  const heading = plainWords(title ?? meta?.title)
  const q = question ?? meta?.question
  const g: ViewGroup = group ?? meta?.group ?? 'Overview'
  const eyebrow = GROUP_INFO[g].label
  return (
    <header data-testid="page-header" className="relative min-w-0 overflow-hidden rounded-panel px-1 py-2 sm:py-3">
      <GroupArt group={g} testId="header-wash" className="pointer-events-none absolute inset-0 opacity-40" />
      <div className="relative flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-3.5">
          {I && (
            <span className="coin shrink-0" aria-hidden="true">
              <Icon icon={I} size={19} />
            </span>
          )}
          <div className="min-w-0">
            <p data-testid="page-eyebrow" className="m-0 mb-0.5 text-xs font-medium text-accent">
              {eyebrow}
            </p>
            <h1 className="font-display text-[1.6rem] font-semibold leading-tight tracking-tight sm:text-[1.85rem]">{heading}</h1>
            {q && <p className="mt-1 max-w-xl text-sm text-muted">{q}</p>}
            {(advice || chips) && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {advice && <AdviceChip />}
                {chips}
              </div>
            )}
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          {actions}
          <JumpMenu />
        </div>
      </div>
    </header>
  )
}

/**
 * The form panel: a glass plate with a label tab (the title). With `onSubmit` it renders a <form> (Enter in a field
 * submits); otherwise a <section>. Put `FormSection`s inside and the primary action in `actions`.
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
  // Inside a labelled Section the page label is the one label above the form: no second tab, the title stays the accessible name.
  const labelled = useContext(SectionLabelledCtx)
  return (
    <Plate
      as={onSubmit ? 'form' : 'section'}
      onSubmit={onSubmit}
      label={title && !labelled ? plainWords(title) : undefined}
      icon={icon}
      ariaLabel={ariaLabel ?? (title ? plainWords(title) : undefined)}
      testId={testId}
      bodyClassName="gap-4 !p-4 sm:!p-5"
      className="h-full"
    >
      {description && <p className="text-sm text-muted">{description}</p>}
      <div className="grid min-w-0 gap-4">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">{actions}</div>}
    </Plate>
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
      {!bare && <div className="group flex items-center gap-2 text-xs font-medium text-muted">
        {icon && <Icon icon={icon} size={14} className="text-accent" />}
        <span id={id}>{title}</span>
        {help != null && (
          <span className="inline-flex opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
            <InfoTip text={help} />
          </span>
        )}
        <span aria-hidden="true" className="ml-1 h-px flex-1 bg-line" />
      </div>}
      <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}
