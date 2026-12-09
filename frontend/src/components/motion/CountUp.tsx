import { MISSING } from '../../lib/words'
import { useAnimatedNumber } from './animatedNumber'
import { MOTION } from './tokens'

export interface CountUpProps {
  value: number | null | undefined
  /** The one formatter for the number (from lib/format). The final text is exactly format(value). */
  format: (n: number) => string
  /** Tween length in ms (default MOTION.draw). */
  durationMs?: number
  /** Wait before the tween starts, in ms (default 0). */
  delayMs?: number
  className?: string
  'data-testid'?: string
  testId?: string
}

/**
 * A number that counts to its value. It tweens from the value it showed last (the first value shows at once).
 * Absent values (null, undefined, NaN) show MISSING. Under reduced motion or in tests the final text shows at once.
 */
export function CountUp({ value, format, durationMs = MOTION.draw, delayMs = 0, className, testId, 'data-testid': dataTestId }: CountUpProps) {
  const n = useAnimatedNumber(value, { durationMs, delayMs })
  const text = n == null ? MISSING : format(n)
  return (
    <span className={['num', className].filter(Boolean).join(' ')} data-testid={dataTestId ?? testId}>
      {text}
    </span>
  )
}
