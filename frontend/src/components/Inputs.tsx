import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
}

/** Accessible radio group rendered as buttons. Arrow keys move and select. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: SegmentedOption<T>[]
  value: T
  onChange: (v: T) => void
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
    <div role="radiogroup" aria-label={label} className="glass inline-flex flex-wrap gap-1 p-1">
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
            className="cursor-pointer rounded-md px-3 py-1 text-sm"
            style={{
              background: on ? 'var(--accent)' : 'transparent',
              color: on ? 'var(--bg)' : 'var(--text)',
              fontWeight: on ? 600 : 400,
              opacity: o.disabled ? 0.5 : 1,
            }}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {o.label}
          </button>
        )
      })}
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
}: {
  label: string
  value: number | null
  onChange: (v: number | null) => void
  min?: number
  max?: number
  step?: number | 'any'
  hint?: ReactNode
}) {
  const id = useId()
  const msgId = `${id}-msg`
  let message = ''
  if (value != null) {
    if (!Number.isFinite(value)) message = 'Enter a number.'
    else if (min != null && value < min) message = `Must be at least ${min}.`
    else if (max != null && value > max) message = `Must be at most ${max}.`
  }
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs" style={{ color: 'var(--text-dim)' }}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        className="glass px-2 py-1 text-sm"
        style={{ color: 'var(--text)', borderColor: message ? 'var(--c6)' : undefined }}
        value={value ?? ''}
        min={min}
        max={max}
        step={step}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? msgId : undefined}
        onChange={(e) => {
          const raw = e.target.value
          onChange(raw === '' ? null : Number(raw))
        }}
      />
      {message ? (
        <span id={msgId} role="alert" className="text-xs" style={{ color: 'var(--c6)' }}>
          {message}
        </span>
      ) : (
        hint != null && (
          <span className="text-xs" style={{ color: 'var(--text-dim)' }}>
            {hint}
          </span>
        )
      )}
    </div>
  )
}
