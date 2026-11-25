import { useId, useRef, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type SelectHTMLAttributes } from 'react'
import { Icon, type LucideIcon } from './icons'
import { InfoTip } from './Tooltip'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
  /** Optional leading icon. */
  icon?: LucideIcon
}

/** Accessible radio group rendered as pill buttons. Arrow keys move and select. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  size = 'md',
}: {
  label: string
  options: SegmentedOption<T>[]
  value: T
  onChange: (v: T) => void
  size?: 'md' | 'sm'
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  const onKey = (e: KeyboardEvent, idx: number) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!dir || enabled.length === 0) return
    e.preventDefault()
    const pos = enabled.indexOf(idx)
    const next = enabled[(pos + dir + enabled.length) % enabled.length]
    onChange(options[next].value)
    refs.current[next]?.focus()
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-control border border-line-strong bg-hover p-0.5"
    >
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
            tabIndex={on || (!enabled.includes(options.findIndex((x) => x.value === value)) && i === enabled[0]) ? 0 : -1}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              size === 'sm' ? 'min-h-7 text-xs' : 'min-h-8 text-sm'
            } ${on ? 'border border-cyan/50 bg-cyan/15 font-semibold text-accent shadow-sm' : 'border border-transparent text-muted hover:text-ink'}`}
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
    <div className={`grid min-w-0 content-start gap-1.5 ${className}`}>
      <span className="flex items-center gap-1">
        <label htmlFor={id} className="text-xs font-medium text-muted">
          {label}
        </label>
        {help != null && <InfoTip text={help} />}
      </span>
      {typeof children === 'function' ? children({ id, ...(error ? { 'aria-invalid': true as const } : {}), ...(hasMsg ? { 'aria-describedby': msgId } : {}) }) : children}
      {error ? (
        <span id={msgId} role="alert" className="text-xs text-down">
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

/** Text / date / password-less single-line input with a label. */
export function TextField({ label, help, hint, error, className, ...input }: CommonField & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>) {
  return (
    <Field label={label} help={help} hint={hint} error={error} className={className}>
      {(p) => <input {...p} {...input} className="field" />}
    </Field>
  )
}

/** Native select with a label. Options are plain `<option>` children. */
export function SelectField({ label, help, hint, error, className, children, ...sel }: CommonField & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'>) {
  return (
    <Field label={label} help={help} hint={hint} error={error} className={className}>
      {(p) => (
        <select {...p} {...sel} className="field">
          {children}
        </select>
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
    <div className="flex items-center gap-2" title={title} style={{ opacity: disabled ? 0.55 : 1 }}>
      <input id={id} type="checkbox" className="size-4 shrink-0 cursor-pointer accent-cyan disabled:cursor-not-allowed" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <label htmlFor={id} className={`text-sm ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        {label}
      </label>
      {help != null && <InfoTip text={help} />}
    </div>
  )
}

/** Labelled numeric input. `value` null = empty. Shows a validation message when out of range. */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  hint,
  help,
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
}) {
  let message = ''
  if (value != null) {
    if (!Number.isFinite(value)) message = 'Enter a number.'
    else if (min != null && value < min) message = `Must be at least ${min}.`
    else if (max != null && value > max) message = `Must be at most ${max}.`
  }
  return (
    <Field label={label} help={help} hint={hint} error={message || null}>
      {(p) => (
        <input
          {...p}
          type="number"
          inputMode="decimal"
          className="field num"
          value={value ?? ''}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const raw = e.target.value
            onChange(raw === '' ? null : Number(raw))
          }}
        />
      )}
    </Field>
  )
}
