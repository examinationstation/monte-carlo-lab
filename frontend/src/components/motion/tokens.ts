// JS mirror of the motion tokens in theme.css (Wave 14 motion spec). tests/motion checks that these match the CSS.
// Durations are milliseconds. Nothing runs longer than MOTION.draw.

export const MOTION = { fast: 150, base: 220, slow: 320, draw: 400, stagger: 40, staggerMax: 6 } as const

/** Cubic bezier control points, as [x1, y1, x2, y2]. */
export const EASE = {
  out: [0.22, 1, 0.36, 1],
  in: [0.4, 0, 1, 1],
  inOut: [0.65, 0, 0.35, 1],
  spring: [0.34, 1.12, 0.64, 1],
} as const

/** The CSS form of an ease, for inline styles: easeCss('out') is `cubic-bezier(0.22, 1, 0.36, 1)`. */
export const easeCss = (k: keyof typeof EASE) => `cubic-bezier(${EASE[k].join(', ')})`
