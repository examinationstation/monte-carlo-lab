import type { ViewGroup } from '../../views/meta'

export type RGB = readonly [number, number, number]
/** Three aurora ribbon colours. */
export type Palette = readonly [RGB, RGB, RGB]

/**
 * One aurora palette per nav group, so moving between areas changes the light:
 * Overview cyan, Simulate cyan-violet, Predict violet-magenta, Strategy teal-amber, Workspace slate.
 */
export const GROUP_PALETTE: Record<ViewGroup, Palette> = {
  Overview: [[34, 211, 238], [56, 160, 248], [99, 102, 241]],
  Simulate: [[34, 211, 238], [99, 102, 241], [139, 92, 246]],
  Predict: [[139, 92, 246], [217, 70, 239], [244, 114, 182]],
  Strategy: [[20, 184, 166], [52, 211, 153], [251, 191, 36]],
  Workspace: [[100, 116, 139], [71, 85, 105], [148, 163, 184]],
}

/** The palette for a nav group (Overview when unknown). */
export function paletteForGroup(g: ViewGroup | undefined): Palette {
  return (g && GROUP_PALETTE[g]) || GROUP_PALETTE.Overview
}

/** Component-wise blend of two palettes (k = 0 gives `a`, 1 gives `b`). */
export function lerpPalette(a: Palette, b: Palette, k: number): Palette {
  const f = Math.min(1, Math.max(0, k))
  const m = (x: RGB, y: RGB): RGB => [x[0] + (y[0] - x[0]) * f, x[1] + (y[1] - x[1]) * f, x[2] + (y[2] - x[2]) * f]
  return [m(a[0], b[0]), m(a[1], b[1]), m(a[2], b[2])]
}

/** Largest per-channel distance between two palettes (used to stop easing once converged). */
export function paletteDistance(a: Palette, b: Palette): number {
  let d = 0
  for (let i = 0; i < 3; i++) for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a[i][c] - b[i][c]))
  return d
}

export const rgba = (c: RGB, a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`
