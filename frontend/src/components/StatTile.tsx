import { useEffect, useRef, useState, type ReactNode } from 'react'
import { TONE_TEXT, type Tone } from './Badge'
import { useCountUp } from './hooks'
import { Icon, type LucideIcon } from './icons'
import { RevealGroup } from './motion/Reveal'
import { Tilt } from './motion/Tilt'
import { InfoTip } from './Tooltip'

export interface StatTileProps {
  label: string
  /** The number (or node) from the API. null / undefined / NaN renders an em dash titled "undefined", never a made-up 0. */
  value: ReactNode | number | null | undefined
  unit?: string
  icon?: LucideIcon
  /** Plain-English explanation of the metric (what it is, how to read it). Shown in an info tooltip. */
  help?: string
  /** Semantic colour of the value and icon: up (good), down (bad), warn, info, accent or neutral. */
  tone?: Tone
  /** Small line under the value, for example "95% confidence". */
  hint?: ReactNode
  /** Turns a number into the displayed text. Default: String(value). */
  format?: (n: number) => string
  /** Count up from 0 once, ONLY for numbers that arrived from the API. Off by default. */
  countUp?: boolean
  /** data-testid (default "stat-tile"). */
  testId?: string
  /** Also put the help text in the tile's native title attribute (legacy MetricCard behaviour). */
  nativeTitle?: boolean
}

/** A metric tile: icon, label, big tabular number, optional help tooltip and hint. */
export function StatTile({ label, value, unit, icon, help, tone = 'neutral', hint, format, countUp = false, testId = 'stat-tile', nativeTitle = false }: StatTileProps) {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : null
  const animated = useCountUp(numeric, countUp && numeric != null)
  const missing = value == null || (typeof value === 'number' && !Number.isFinite(value))
  // Hover dwell (450 ms, mouse only) reveals the plain-English help bubble.
  const [dwell, setDwell] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const toneVar = { up: '--up', down: '--down', warn: '--warn', info: '--info', accent: '--accent-1', neutral: '--accent-1' }[tone]
  const shown: ReactNode = missing ? '—' : numeric != null ? (format ? format(animated ?? numeric) : String(animated != null && countUp ? roundLike(animated, numeric) : numeric)) : value
  return (
    <Tilt
      data-testid={testId}
      title={nativeTitle ? help : undefined}
      className="glass lift stat-glow relative flex min-w-0 flex-col gap-1.5 overflow-hidden p-4"
      style={{ ['--tone' as string]: `var(${toneVar})` }}
      onPointerEnter={(e) => {
        if (!help || e.pointerType === 'touch') return
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setDwell(true), 450)
      }}
      onPointerLeave={() => {
        window.clearTimeout(timer.current)
        setDwell(false)
      }}
    >
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px opacity-70" style={{ background: 'var(--grad)' }} />
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        {icon && (
          <span className={`grid size-6 shrink-0 place-items-center rounded-lg bg-hover ${TONE_TEXT[tone === 'neutral' ? 'accent' : tone]}`}>
            <Icon icon={icon} size={14} />
          </span>
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
        {help && <InfoTip text={help} forceOpen={dwell} />}
      </div>
      <div
        className={`num min-w-0 text-2xl font-semibold leading-tight [overflow-wrap:anywhere] ${TONE_TEXT[tone]}`}
        title={missing ? 'undefined' : undefined}
      >
        {shown}
        {!missing && unit ? <span className="ml-1 text-sm font-normal text-muted">{unit}</span> : null}
      </div>
      {hint != null && <div className="text-xs text-muted">{hint}</div>}
    </Tilt>
  )
}

/** While counting, keep the same number of decimals as the final value so the width does not jump. */
function roundLike(v: number, target: number): number {
  const s = String(target)
  const dec = s.includes('.') ? s.split('.')[1].length : 0
  return Number(v.toFixed(Math.min(dec, 6)))
}

/** A responsive row of StatTiles: wraps, never overflows (minmax(0,1fr)). The tiles reveal one after another on scroll. */
export function StatGrid({ children, min = 170 }: { children: ReactNode; min?: number }) {
  return (
    <RevealGroup className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))` }}>
      {children}
    </RevealGroup>
  )
}
