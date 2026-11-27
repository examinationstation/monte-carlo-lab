import type { ViewGroup } from '../../views/meta'

export type RGB = readonly [number, number, number]
/** Three aurora ribbon colours. */
export type Palette = readonly [RGB, RGB, RGB]

/**
 * One warm aurora palette per nav group, so moving between areas changes the light:
 * Overview amber, coral and violet (sunrise); Simulate amber, orange and rose; Predict violet, magenta and rose;
 * Strategy teal, mint and amber; Workspace dusk blue and violet. The same hues drive the group art scenes.
 */
export const GROUP_PALETTE: Record<ViewGroup, Palette> = {
  Overview: [[255, 176, 102], [255, 111, 142], [167, 139, 250]],
  Simulate: [[255, 176, 102], [255, 128, 96], [255, 111, 142]],
  Predict: [[167, 139, 250], [217, 70, 239], [255, 111, 142]],
  Strategy: [[45, 212, 191], [52, 211, 153], [251, 191, 36]],
  Workspace: [[130, 140, 200], [100, 116, 180], [167, 139, 250]],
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
