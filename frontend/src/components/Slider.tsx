import { CircleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Icon } from './icons'
import { FOCUS } from './styles'
import { InfoTip } from './Tooltip'

export interface SliderFieldProps {
  label: string
  value: number | null
  /** Live while dragging or typing (cheap previews only). */
  onChange: (v: number) => void
  /** Pointer release, key step, Enter or blur. Never called when the value equals the value at the start of the interaction. */
  onCommit?: (v: number) => void
  min: number
  max: number
  step: number
  /** log: the slider position maps to log10(value). */
  scale?: 'linear' | 'log'
  /** Suffix inside the field, for example "%" or "days". */
  unit?: string
  /** Readout text for aria-valuetext. */
  format?: (v: number) => string
  help?: string
  error?: string
  disabled?: boolean
  /** Quick chips under the track (1Y 3Y 5Y 10Y). */
  marks?: { value: number; label: string }[]
  /** data-testid on the wrapper; the range gets `${testId}-range`, the field `${testId}-field`. */
  testId?: string
  /** Element id of the number field (the horizon keeps id="cb-horizon"). */
  id?: string
  /** Custom slider mapping (the paths slider passes its own). `fromPosition(toPosition(v))` must give v back. */
  toPosition?: (v: number) => number
  fromPosition?: (p: number) => number
  /** Visual slider range when narrower than min..max (the field validates min..max). */
  sliderMin?: number
  sliderMax?: number
}

const STEP_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'])
const clean = (n: number) => Number(n.toPrecision(12))
const RANGE_STEPS = 1000

/** Transparent native track, 16 px circle thumb: surface fill, 2 px accent border, 4 px accent soft ring on hover. */
const THUMB = [
  '[&::-webkit-slider-runnable-track]:bg-transparent [&::-moz-range-track]:bg-transparent',
  '[&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-solid [&::-webkit-slider-thumb]:border-accent [&::-webkit-slider-thumb]:bg-surface',
  '[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-solid [&::-moz-range-thumb]:border-accent [&::-moz-range-thumb]:bg-surface',
  'hover:[&::-webkit-slider-thumb]:shadow-[0_0_0_4px_var(--accent-soft)] hover:[&::-moz-range-thumb]:shadow-[0_0_0_4px_var(--accent-soft)]',
  '[&::-webkit-slider-thumb]:transition-[box-shadow,border-color] [&::-webkit-slider-thumb]:duration-(--dur-fast) [&::-webkit-slider-thumb]:ease-(--ease-out)',
  '[&::-moz-range-thumb]:transition-[box-shadow,border-color] [&::-moz-range-thumb]:duration-(--dur-fast) [&::-moz-range-thumb]:ease-(--ease-out)',
].join(' ')

/**
 * A slider and a number field that edit one value, named by one visible label (`role="slider"` and `role="spinbutton"`).
 * `onChange` is live; `onCommit` fires once per finished interaction and only if the value really changed.
 * Empty or non numeric typing never commits: the field shows an error and the last valid value stays.
 */
export function SliderField({
  label, value, onChange, onCommit, min, max, step, scale = 'linear', unit, format, help, error, disabled = false, marks, testId, id,
  toPosition, fromPosition, sliderMin, sliderMax,
}: SliderFieldProps) {
  const uid = useId()
  const fieldId = id ?? `${uid}-field`
  const labelId = `${uid}-label`
  const msgId = `${uid}-msg`
  const [draft, setDraft] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)

  // Value at the start of the current interaction (null: none running). Compared on commit so unchanged values stay silent.
  const sliderBase = useRef<number | null>(null)
  const fieldBase = useRef<number | null>(null)
  const live = useRef<number | null>(value)
  const keyStep = useRef(false)
  const fieldStepKey = useRef(false)
  useEffect(() => {
    live.current = value
  })

  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const snap = (v: number) => (step > 0 ? clean(Math.round(v / step) * step) : v)

  // Slider geometry (position space).
  const lo = sliderMin ?? min
  const hi = sliderMax ?? max
  const mapped = toPosition != null || scale === 'log'
  const toPos = toPosition ?? (scale === 'log' ? (v: number) => Math.log10(Math.max(v, Number.MIN_VALUE)) : (v: number) => v)
  const pMin = toPos(lo)
  const pMax = toPos(hi)
  const pStep = mapped ? (pMax - pMin) / RANGE_STEPS : step
  const fromPos = (p: number) => {
    if (fromPosition) return fromPosition(p)
    const raw = scale === 'log' ? Math.pow(10, p) : p
    return clamp(snap(raw))
  }
  const pos = value == null ? pMin : Math.min(pMax, Math.max(pMin, toPos(value)))
  const fraction = pMax > pMin ? (pos - pMin) / (pMax - pMin) : 0

  const shown = draft ?? (value == null ? '' : String(clean(value)))
  const message = error ?? localError ?? undefined
  const valueText = value == null ? undefined : format ? format(value) : String(clean(value))

  const commit = (v: number, base: number | null) => {
    if (base == null || v !== base) onCommit?.(v)
  }

  // ----- slider -----
  const finishSlider = () => {
    const base = sliderBase.current
    sliderBase.current = null
    keyStep.current = false
    const cur = live.current
    if (base == null || cur == null) return
    if (cur !== base) onCommit?.(cur)
  }
  const onRange = (raw: string) => {
    const v = fromPos(Number(raw))
    if (!Number.isFinite(v)) return
    setDraft(null)
    setLocalError(null)
    if (sliderBase.current == null) sliderBase.current = live.current
    const before = sliderBase.current
    live.current = v
    onChange(v)
    if (keyStep.current) {
      sliderBase.current = null
      commit(v, before)
    }
  }
  const onRangeKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (STEP_KEYS.has(e.key)) keyStep.current = true
  }

  // ----- number field -----
  const parse = (text: string): number | null => {
    if (text.trim() === '') return null
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  const onFieldFocus = () => {
    fieldBase.current = live.current
  }
  const onFieldChange = (text: string, stepped: boolean) => {
    if (fieldBase.current == null && live.current != null) fieldBase.current = live.current
    const n = parse(text)
    if (n == null) {
      setDraft(text)
      setLocalError('Enter a number.')
      return
    }
    setLocalError(null)
    if (stepped) {
      // Arrow keys on the spinbutton: a finished step.
      const c = clamp(n)
      setDraft(null)
      const before = fieldBase.current
      fieldBase.current = c
      live.current = c
      onChange(c)
      commit(c, before)
      return
    }
    setDraft(text)
    if (n >= min && n <= max) {
      live.current = n
      onChange(n)
    }
  }
  const finishField = (reason: 'enter' | 'blur') => {
    if (draft == null) {
      if (reason === 'blur') fieldBase.current = null
      return
    }
    const n = parse(draft)
    if (n == null) {
      setLocalError('Enter a number.')
      if (reason === 'blur') {
        setDraft(null) // keep the last valid value on screen, the error stays
        fieldBase.current = null
      }
      return
    }
    const c = clamp(n)
    const before = fieldBase.current
    setDraft(null)
    setLocalError(null)
    if (c !== live.current) {
      live.current = c
      onChange(c)
    }
    fieldBase.current = reason === 'enter' ? c : null
    commit(c, before)
  }

  const markClick = (v: number) => {
    const before = live.current
    setDraft(null)
    setLocalError(null)
    if (v !== before) {
      live.current = v
      onChange(v)
      onCommit?.(v)
    }
  }

  return (
    <div data-testid={testId} className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1">
          <label id={labelId} htmlFor={fieldId} className="text-xs font-medium text-ink-2">
            {label}
          </label>
          {help != null && <InfoTip text={help} label={`About ${label}`} />}
        </span>
        <span className="relative block w-24 shrink-0">
          <input
            id={fieldId}
            type="number"
            inputMode="decimal"
            aria-labelledby={labelId}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? msgId : undefined}
            data-testid={testId ? `${testId}-field` : undefined}
            className={`field num w-full text-right ${unit ? 'pr-9' : ''}`}
            value={shown}
            min={min}
            max={max}
            step="any"
            disabled={disabled}
            onFocus={onFieldFocus}
            onChange={(e) => onFieldChange(e.target.value, fieldStepKey.current)}
            onKeyDown={(e) => {
              fieldStepKey.current = e.key === 'ArrowUp' || e.key === 'ArrowDown'
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                finishField('enter')
              }
            }}
            onKeyUp={() => {
              fieldStepKey.current = false
            }}
            onBlur={() => finishField('blur')}
          />
          {unit && <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">{unit}</span>}
        </span>
      </div>
      <div className="relative h-8">
        <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-sm border border-control bg-surface-2" />
        <span aria-hidden="true" className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-sm bg-accent" style={{ width: `calc(8px + (100% - 16px) * ${fraction})` }} />
        <input
          type="range"
          aria-labelledby={labelId}
          aria-valuetext={valueText}
          data-testid={testId ? `${testId}-range` : undefined}
          className={`absolute inset-0 m-0 h-8 w-full cursor-pointer appearance-none bg-transparent disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS} ${THUMB}`}
          min={pMin}
          max={pMax}
          step={pStep}
          value={pos}
          disabled={disabled}
          onKeyDown={onRangeKeyDown}
          onPointerDown={() => {
            sliderBase.current = live.current
          }}
          onPointerUp={finishSlider}
          onPointerCancel={finishSlider}
          onKeyUp={() => {
            keyStep.current = false
          }}
          onBlur={finishSlider}
          onChange={(e) => onRange(e.target.value)}
        />
      </div>
      {marks && marks.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {marks.map((m) => (
            <button
              key={m.label}
              type="button"
              disabled={disabled}
              aria-pressed={value === m.value}
              onClick={() => markClick(m.value)}
              className={`h-8 cursor-pointer rounded-sm border px-2 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS} ${
                value === m.value ? 'border-transparent bg-accent-soft text-accent' : 'border-control bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
      {message && (
        <span id={msgId} role="alert" className="flex items-center gap-1 text-xs text-loss">
          <Icon icon={CircleAlert} size={12} />
          {message}
        </span>
      )}
    </div>
  )
}
