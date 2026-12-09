import { ChevronDown, CircleAlert } from 'lucide-react'
import { useId, useRef, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from 'react'
import { Icon, type LucideIcon } from './icons'
import { FOCUS, MOTION, PRESS, TOUCH_HIT } from './styles'
import { InfoTip } from './Tooltip'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
  /** Optional leading icon. */
  icon?: LucideIcon
}

/** Roving tabindex plus arrow, Home and End keys over the enabled options. Shared by Segmented and Tabs. */
function useRoving<T extends string>(options: { value: T; disabled?: boolean }[], value: T, onChange: (v: T) => void) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  const current = options.findIndex((x) => x.value === value)
  const onKey = (e: KeyboardEvent, idx: number) => {
    if (enabled.length === 0) return
    let next = -1
    const pos = enabled.indexOf(idx)
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[(pos + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = enabled[(pos - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (next < 0) return
    e.preventDefault()
    onChange(options[next].value)
    refs.current[next]?.focus()
  }
  const tabIndex = (i: number) => (i === current || (!enabled.includes(current) && i === enabled[0]) ? 0 : -1)
  return { refs, onKey, tabIndex }
}

/** Accessible radio group on a `surface-2` track. Arrow keys move and select; the selected option is a bordered surface chip. */
export function Segmented<T extends string>({
  label, options, value, onChange, size = 'md',
}: {
  label: string
  options: SegmentedOption<T>[]
  value: T
  onChange: (v: T) => void
  size?: 'md' | 'sm'
}) {
  const { refs, onKey, tabIndex } = useRoving(options, value, onChange)
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-md border border-line bg-transparent p-0.5">
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={o.disabled}
            tabIndex={tabIndex(i)}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-sm border px-3 font-medium disabled:cursor-not-allowed disabled:opacity-45 ${PRESS} ${TOUCH_HIT} ${FOCUS} ${
              size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm'
            } ${on ? 'border-transparent bg-surface-2 text-ink' : 'border-transparent text-ink-2 hover:text-ink'}`}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.icon && <Icon icon={o.icon} size={size === 'sm' ? 13 : 15} />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export interface TabOption<T extends string> extends SegmentedOption<T> {
  /** id of the panel this tab controls (aria-controls). */
  panelId?: string
}

/** Page tabs: `role="tablist"`, a 2 px accent underline marks the active tab. Arrows, Home and End move and select. */
export function Tabs<T extends string>({
  label, tabs, value, onChange,
}: {
  label: string
  tabs: TabOption<T>[]
  value: T
  onChange: (v: T) => void
}) {
  const { refs, onKey, tabIndex } = useRoving(tabs, value, onChange)
  return (
    <div role="tablist" aria-label={label} className="flex max-w-full items-end gap-4 overflow-x-auto border-b border-line">
      {tabs.map((t, i) => {
        const on = t.value === value
        return (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={t.panelId}
            disabled={t.disabled}
            tabIndex={tabIndex(i)}
            className={`-mb-px inline-flex h-9 cursor-pointer items-center gap-1 border-0 border-b-2 bg-transparent px-1 text-sm font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-45 ${PRESS} ${TOUCH_HIT} ${FOCUS} ${
              on ? 'border-accent text-ink' : 'border-transparent text-ink-2 hover:text-ink'
            }`}
            onClick={() => onChange(t.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.icon && <Icon icon={t.icon} size={15} />}
            {t.label}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Label + control + help + error wrapper. Pass a render function to receive the generated id and aria props:
 * `<Field label="Seed">{(p) => <input className="field" {...p} />}</Field>`.
 */
export function Field({
  label, help, hint, error, children, className = '', htmlFor,
}: {
  label: string
  /** Plain-English explanation shown in an info tooltip next to the label. */
  help?: ReactNode
  /** Small helper text under the control (hidden while there is an error). */
  hint?: ReactNode
  error?: string | null
  children: ReactNode | ((p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode)
  className?: string
  /** Use with a non-function child that has its own id. */
  htmlFor?: string
}) {
  const uid = useId()
  const id = htmlFor ?? uid
  const msgId = `${uid}-msg`
  const hasMsg = !!error || hint != null
  return (
    <div className={`grid min-w-0 content-start gap-1 ${className}`}>
      <span className="flex min-h-5 items-center gap-1">
        <label htmlFor={id} className="text-xs font-medium text-ink-2">
          {label}
        </label>
        {help != null && <InfoTip text={help} label={`About ${label}`} />}
      </span>
      {typeof children === 'function' ? children({ id, ...(error ? { 'aria-invalid': true as const } : {}), ...(hasMsg ? { 'aria-describedby': msgId } : {}) }) : children}
      {error ? (
        <span id={msgId} role="alert" className="flex items-center gap-1 text-xs text-loss">
          <Icon icon={CircleAlert} size={12} />
          {error}
        </span>
      ) : (
        hint != null && (
          <span id={msgId} className="text-xs text-muted">
            {hint}
          </span>
        )
      )}
    </div>
  )
}

type CommonField = { label: string; help?: ReactNode; hint?: ReactNode; error?: string | null; className?: string }

/** Text / date single-line input with a label. */
export function TextField({ label, help, hint, error, className, ...input }: CommonField & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>) {
  return (
    <Field label={label} help={help} hint={hint} error={error} className={className}>
      {(p) => <input {...p} {...input} className="field" />}
    </Field>
  )
}

/** Native select with a label and a chevron. Options are plain `<option>` children. */
export function SelectField({ label, help, hint, error, className, children, ...sel }: CommonField & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>) {
  return (
    <Field label={label} help={help} hint={hint} error={error} className={className}>
      {(p) => (
        <span className="relative block min-w-0">
          <select {...p} {...sel} className="field w-full cursor-pointer appearance-none pr-8">
            {children}
          </select>
          <Icon icon={ChevronDown} size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
        </span>
      )}
    </Field>
  )
}

/** Checkbox with a label (and optional help). */
export function CheckField({
  label, help, checked, onChange, disabled, title,
}: { label: string; help?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }) {
  const id = useId()
  return (
    <div className={`flex items-center gap-2 ${disabled ? 'opacity-45' : ''}`} title={title}>
      <input id={id} type="checkbox" className={`size-4 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed ${FOCUS}`} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id} className={`text-sm text-ink ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        {label}
      </label>
      {help != null && <InfoTip text={help} label={`About ${label}`} />}
    </div>
  )
}

/**
 * On and off setting. `role="switch"`, Space or Enter toggles, the label sits to the right.
 * 36 by 20 track, 16 px knob (design-system section 7).
 */
export function Switch({
  label, checked, onChange, testId, disabled = false,
}: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className={`inline-flex min-h-8 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-sm text-ink disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS} rounded-sm`}
    >
      <span
        aria-hidden="true"
        className={`relative inline-block h-5 w-9 shrink-0 rounded-md border ${MOTION} ${checked ? 'border-accent bg-accent' : 'border-control bg-surface-2'}`}
      >
        <span
          className={`absolute top-px size-4 rounded-sm bg-surface transition-[left] duration-(--dur-fast) ease-(--ease-out) ${checked ? 'left-4' : 'left-0.5'}`}
        />
      </span>
      {label}
    </button>
  )
}

/** Labelled numeric input (right aligned, tabular, capped at 10rem wide: D12). `value` null = empty. Shows a validation message when out of range. */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  hint,
  help,
  unit,
  id,
  disabled,
}: {
  label: string
  value: number | null
  onChange: (v: number | null) => void
  min?: number
  max?: number
  step?: number | 'any'
  hint?: ReactNode
  /** Plain-English explanation in an info tooltip. */
  help?: ReactNode
  /** Suffix shown inside the field, for example "%". */
  unit?: string
  /** Use a fixed element id (otherwise generated). */
  id?: string
  disabled?: boolean
}) {
  let message = ''
  if (value != null) {
    if (!Number.isFinite(value)) message = 'Enter a number.'
    else if (min != null && value < min) message = `Must be at least ${min}.`
    else if (max != null && value > max) message = `Must be at most ${max}.`
  }
  return (
    <Field label={label} help={help} hint={hint} error={message || null} htmlFor={id}>
      {(p) => (
        <span className="relative block min-w-0 max-w-40">
          <input
            {...p}
            type="number"
            inputMode="decimal"
            className={`field num w-full text-right ${unit ? 'pr-9' : ''}`}
            value={value ?? ''}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value
              onChange(raw === '' ? null : Number(raw))
            }}
          />
          {unit && <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{unit}</span>}
        </span>
      )}
    </Field>
  )
}
