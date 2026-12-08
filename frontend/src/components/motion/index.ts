// Motion kit. Wave 13 keeps only Reveal (a 200 ms fade), Section and Advanced. Tilt, Magnetic, PointerSheen and ScrollProgress
// are inert shims until 13c deletes them.
export { Reveal, RevealGroup, type RevealProps, type RevealGroupProps } from './Reveal'
export { Tilt, type TiltProps } from './Tilt'
export { Magnetic, useMagnetic } from './Magnetic'
export { useRipple } from './Ripple'
export { ScrollProgress } from './ScrollProgress'
export { Section, SectionScope, useSections, type SectionProps, type SectionEntry } from './Section'
export { Advanced, type AdvancedProps } from './Advanced'
export { PointerSheen, pointerState } from './pointer'
export { scrollState, subscribeScroll, useScrolled } from './scroll'
export { usePointerFx, useRevealEnabled, useFinePointer } from './useMotionEnabled'
