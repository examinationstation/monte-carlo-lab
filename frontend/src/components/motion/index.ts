// Motion kit (Wave 13): Reveal (a 200 ms fade), Section and Advanced.
export { Reveal, RevealGroup, type RevealProps, type RevealGroupProps } from './Reveal'
export { Section, SectionScope, useSections, type SectionProps, type SectionEntry } from './Section'
export { Advanced, type AdvancedProps } from './Advanced'
export { useRevealEnabled } from './useMotionEnabled'

// Motion kit (Wave 14): tokens mirror, prefs, count up, stagger, skeletons, view swap, view transitions, press.
export { MOTION, EASE, easeCss } from './tokens'
export { useMotionPrefs, setMotionInTest, motionEnabledNow } from './prefs'
export { CountUp, type CountUpProps } from './CountUp'
export { useAnimatedNumber, type AnimatedNumberOptions } from './animatedNumber'
export { Stagger, StaggerItem, type StaggerProps, type StaggerItemProps } from './Stagger'
export { SkeletonFan, SkeletonStat, SkeletonText, type SkeletonFanProps, type SkeletonStatProps, type SkeletonTextProps } from './Skeletons'
export { ViewSwap, type ViewSwapProps } from './ViewSwap'
export { withViewTransition, type ViewTransitionOptions } from './viewTransition'
export { usePressable } from './pressable'
