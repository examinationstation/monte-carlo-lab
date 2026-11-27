import { useId, type ReactNode } from 'react'
import { GROUP_INFO, VIEW_BY_ID, type ViewGroup, type ViewId } from '../views/meta'
import { plainWords } from '../lib/words'
import { AdviceChip } from './Badge'
import { GroupArt } from './GroupArt'
import { Icon, type LucideIcon } from './icons'
import { JumpMenu } from './JumpMenu'
import { Plate } from './Plate'
import { InfoTip } from './Tooltip'

/**
 * Page title block shared by every view, drawn as a glass plate with a group art band. It carries:
 *  - the group eyebrow above the title (for example "Predict"), the view icon, the h1 and a one line question;
 *  - the "Research only, not investment advice" chip;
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
  /** Extra chips/badges next to the advice chip (for example a SampleBadge). */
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
    <Plate as="div" testId="page-header" bodyClassName="!gap-0 overflow-hidden !px-5 !py-5 sm:!px-7 sm:!py-6" tone="accent">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <GroupArt group={g} seed={view ?? heading} className="absolute inset-y-0 right-0 h-full w-full opacity-90 [mask-image:linear-gradient(90deg,transparent_38%,#000_78%)]" />
      </div>
      <div aria-hidden="true" data-testid="hero-scrim" className="hero-scrim pointer-events-none absolute inset-0 opacity-60" />
      <div className="text-on-art relative flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-4">
          {I && (
            <span className="coin !size-14 shrink-0" aria-hidden="true">
              <Icon icon={I} size={26} />
            </span>
          )}
          <div className="min-w-0">
            <p data-testid="page-eyebrow" className="m-0 mb-1 text-xs font-bold uppercase tracking-[0.18em] text-accent">
              {eyebrow}
            </p>
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight sm:text-4xl">{heading}</h1>
            {q && <p className="mt-1.5 max-w-xl text-sm text-muted sm:text-base">{q}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {advice && <AdviceChip />}
              {chips}
            </div>
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">
          {actions}
          <JumpMenu />
        </div>
      </div>
    </Plate>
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
  return (
    <Plate
      as={onSubmit ? 'form' : 'section'}
      onSubmit={onSubmit}
      label={title ? plainWords(title) : undefined}
      icon={icon}
      ariaLabel={ariaLabel ?? title}
      testId={testId}
      bodyClassName="gap-5 !p-4 sm:!p-5"
      className="h-full"
    >
      {description && <p className="text-sm text-muted">{description}</p>}
      <div className="grid min-w-0 gap-5">{children}</div>
      {actions && <div className="flex flex-wrap items-center gap-3 border-t border-dashed border-line-strong pt-4">{actions}</div>}
    </Plate>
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
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted">
        {icon && <Icon icon={icon} size={14} className="text-accent" />}
        <span id={id}>{title}</span>
        {help != null && <InfoTip text={help} />}
        <span aria-hidden="true" className="ml-1 h-px flex-1" style={{ background: 'repeating-linear-gradient(90deg, var(--border-strong) 0 4px, transparent 4px 8px)' }} />
      </div>
      <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
        {children}
      </div>
    </div>
  )
}
