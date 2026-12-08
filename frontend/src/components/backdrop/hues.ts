import type { ViewGroup } from '../../views/meta'

export type RGB = readonly [number, number, number]
export type Palette = readonly [RGB, RGB, RGB]

const NEUTRAL: Palette = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]

/** Placeholder since Wave 13: groups no longer have hues (the app has one accent). Deleted in 13c. */
export const GROUP_PALETTE: Record<ViewGroup, Palette> = {
  Overview: NEUTRAL, Simulate: NEUTRAL, Predict: NEUTRAL, Strategy: NEUTRAL, Workspace: NEUTRAL,
}

/** The palette for a nav group (always the neutral placeholder). */
export function paletteForGroup(_g: ViewGroup | undefined): Palette {
  return NEUTRAL
}
