import { MISSING, minus } from '../lib/words'

/** Text for one cell: a missing value reads "Not available", a leading hyphen minus becomes a true minus sign. */
export function cellText(v: string | number | null | undefined): string {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return MISSING
  return minus(String(v))
}

