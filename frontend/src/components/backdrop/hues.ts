import type { ViewGroup } from '../../views/meta'

export type RGB = readonly [number, number, number]
/** Three aurora ribbon colours. */
export type Palette = readonly [RGB, RGB, RGB]

/**
 * One quiet glow palette per nav group, subtle variations of indigo, violet and blue, so moving between areas shifts the
 * light a little: Overview indigo, violet and blue; Simulate indigo to azure; Predict violet; Strategy blue;
 * Workspace slate indigo. The same hues tint the page header washes.
 */
export const GROUP_PALETTE: Record<ViewGroup, Palette> = {
  Overview: [[110, 112, 240], [150, 120, 245], [80, 140, 235]],
  Simulate: [[96, 110, 240], [120, 130, 250], [70, 150, 235]],
  Predict: [[140, 100, 245], [170, 110, 250], [110, 120, 240]],
  Strategy: [[80, 130, 240], [60, 160, 235], [110, 120, 245]],
  Workspace: [[100, 110, 200], [90, 100, 180], [130, 120, 220]],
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
