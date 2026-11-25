import {
  CircleCheck, CircleDashed, CircleX, FlaskConical, LoaderCircle, SlidersHorizontal, TrendingUp, Waypoints, Ban,
  type LucideIcon, type LucideProps,
} from 'lucide-react'
import type { RunKind, RunStatus } from '../api/client'

export type { LucideIcon }

/**
 * Decorative icon: aria-hidden, 1.75 stroke, 18 px by default. Pass `label` for an icon that carries meaning on its own.
 * (Import any lucide icon by name in your own file: `import { Gauge } from 'lucide-react'`. It tree-shakes.)
 */
export function Icon({ icon: I, size = 18, label, className, ...rest }: { icon: LucideIcon; size?: number; label?: string; className?: string } & Omit<LucideProps, 'ref' | 'size'>) {
  return label ? (
    <I size={size} strokeWidth={1.75} role="img" aria-label={label} className={className} {...rest} />
  ) : (
    <I size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" className={className} {...rest} />
  )
}

/** Icon for each kind of saved run. */
export const KIND_ICON: Record<RunKind, LucideIcon> = {
  simulate: Waypoints,
  forecast: TrendingUp,
  backtest: FlaskConical,
  optimise: SlidersHorizontal,
}

/** Icon for each run status. */
export const STATUS_ICON: Record<RunStatus, LucideIcon> = {
  queued: CircleDashed,
  running: LoaderCircle,
  done: CircleCheck,
  error: CircleX,
  cancelled: Ban,
}
