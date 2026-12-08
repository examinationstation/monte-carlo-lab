import type { ViewGroup } from '../../views/meta'

/** Inert since Wave 13 (no canvas, no glow, no parallax): renders nothing. Deleted in 13c. */
export function Backdrop(_props: { group: ViewGroup }) {
  return null
}
