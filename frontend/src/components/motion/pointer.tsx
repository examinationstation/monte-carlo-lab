/** Kept so older imports compile. Nothing writes to it any more. */
export const pointerState = { nx: 0.5, ny: 0.5, active: false }

/** Inert since Wave 13 (no sheen, no parallax): renders nothing. Deleted in 13c. */
export function PointerSheen() {
  return null
}
