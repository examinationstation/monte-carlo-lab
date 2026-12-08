import type { ViewGroup } from '../views/meta'

/** Inert since Wave 13 (no decorative washes). Renders nothing; kept so older imports compile, deleted in 13c. */
export function GroupArt(_props: { group: ViewGroup; className?: string; seed?: string; testId?: string }) {
  return null
}
