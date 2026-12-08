import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { MINUS, MISSING } from '../lib/words'
import { TONE_TEXT, type Tone } from './Badge'
import { Icon, type LucideIcon } from './icons'
import { CountUp } from './motion/CountUp'
import { useMotionPrefs } from './motion/prefs'
import { InfoTip } from './Tooltip'

export interface StatCardProps {
  label: string
  /** The number (or node) from the API. null / undefined / NaN renders "Not available", never a made up 0. */
  value: number | ReactNode | null | undefined
  /** Turns a number into the displayed text. Default: String(value). */
  format?: (n: number) => string
  unit?: string
  /** Colours the value (risk cards use warning) . */
  tone?: Tone
  /** Signed change line with an arrow icon. */
  delta?: number | null
  deltaFormat?: (n: number) => string
  /** Render the delta as a muted chip (the sign keeps its colour and arrow). */
  deltaChip?: boolean
  /** One plain line under the value that says what the number means, for example "Half of paths end above this". */
  meaning?: ReactNode
  /** Muted line after a divider, for example the loss in money terms for VaR. */
  context?: ReactNode
  /** Small line under the value, for example "95% confidence". */
  hint?: ReactNode
  /** Plain English explanation of the metric, shown in an info tip. */
  help?: string
  icon?: LucideIcon
  /** md: text-lg. lg: the .type-kpi display size. */
  size?: 'md' | 'lg'
  /** Tween from the previous value to the new one (default on; off under reduced motion, in tests and when motion is off). */
  countUp?: boolean
  /** Wait before the count up starts, in ms (for a stagger after the card reveal). */
  delayMs?: number
  /** data-testid (default "stat-tile"). */
  testId?: string
  /** Also put the help text in the card's native title attribute. */
  nativeTitle?: boolean
}

function deltaText(delta: number, fmt?: (n: number) => string): string {
  let text = fmt ? fmt(delta) : String(Math.abs(delta))
  if (text.startsWith('-')) text = MINUS + text.slice(1)
  if (delta > 0 && !text.startsWith('+')) text = `+${text}`
  else if (delta < 0 && !text.startsWith(MINUS)) text = `${MINUS}${text}`
  return text
}

/**
 * A metric card: label, big tabular value (counting up to its number), optional meaning line, delta (a line or a muted
 * chip), hint, a context line after a divider, and a help tip. Flat surface with the card depth, no glow.
 */
export function StatCard({
  label, value, format, unit, tone = 'neutral', delta, deltaFormat, deltaChip = false, meaning, context, hint, help, icon,
  size = 'md', countUp = true, delayMs = 0, testId = 'stat-tile', nativeTitle = false,
}: StatCardProps) {
  const { enabled } = useMotionPrefs()
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : null
  const missing = value == null || (typeof value === 'number' && !Number.isFinite(value))
  const toText = format ?? String
  const valueClass = `num min-w-0 [overflow-wrap:break-word] ${size === 'lg' ? 'type-kpi' : 'text-lg font-semibold'} ${missing ? 'text-muted' : TONE_TEXT[tone]}`
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta)
  const deltaTone = !hasDelta ? 'text-muted' : delta > 0 ? 'text-gain' : delta < 0 ? 'text-loss' : 'text-muted'

  let valueNode: ReactNode
  if (missing) valueNode = <span className={`${valueClass}`}>{MISSING}</span>
  else if (numeric != null && countUp && enabled) valueNode = <CountUp value={numeric} format={toText} delayMs={delayMs} className={valueClass} />
  else if (numeric != null) valueNode = <span className={valueClass}>{toText(numeric)}</span>
  else valueNode = <span className={valueClass}>{value}</span>

  return (
    <div data-testid={testId} data-tone={tone} title={nativeTitle ? help : undefined} className="card flex min-h-24 min-w-0 flex-col gap-1">
      <div className="flex items-center gap-1 text-xs font-medium text-ink-2">
        {icon && <Icon icon={icon} size={14} className="shrink-0 text-muted" />}
        <span className="min-w-0">{label}</span>
        {help && <InfoTip text={help} label={`About ${label}`} />}
      </div>
      <div className="min-w-0" title={missing ? 'undefined' : undefined}>
        {valueNode}
        {!missing && unit ? <span className="ml-1 text-sm font-normal text-muted">{unit}</span> : null}
      </div>
      {meaning != null && <div className="text-sm text-ink-2">{meaning}</div>}
      {hasDelta &&
        (deltaChip ? (
          <div className={`num flex w-fit items-center gap-1 rounded-sm bg-surface-2 px-2 py-0.5 text-xs ${deltaTone}`}>
            {delta !== 0 && <Icon icon={delta > 0 ? ArrowUp : ArrowDown} size={12} />}
            {deltaText(delta, deltaFormat)}
          </div>
        ) : (
          <div className={`num flex items-center gap-1 text-xs ${deltaTone}`}>
            {delta !== 0 && <Icon icon={delta > 0 ? ArrowUp : ArrowDown} size={12} />}
            {deltaText(delta, deltaFormat)}
          </div>
        ))}
      {hint != null && <div className="text-xs text-muted">{hint}</div>}
      {context != null && <div className="mt-auto border-t border-line pt-2 text-xs text-muted">{context}</div>}
    </div>
  )
}

const GRID_COLS = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 6: 'lg:grid-cols-6' } as const

/** A row of stat cards: 2 up below lg, `cols` (3, 4 or 6) from lg. Never 3 plus 1 at narrow widths, never overflows. */
export function StatGrid({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 6; /** Ignored since the fix round (kept so callers still compile). */ min?: number }) {
  return <div className={`grid grid-cols-2 gap-4 ${GRID_COLS[cols]}`}>{children}</div>
}
