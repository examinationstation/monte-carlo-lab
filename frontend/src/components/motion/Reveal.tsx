import { motion, type Variants } from 'framer-motion'
import { Children, createContext, isValidElement, useContext, useRef, type CSSProperties, type ReactNode } from 'react'
import { useRevealEnabled } from './useMotionEnabled'

// Wave 13: a 200 ms opacity fade (--dur-base, --ease-out). No rise, no blur.
const EASE = [0.2, 0, 0, 1] as const
const HIDDEN = { opacity: 0 }
const SHOWN = { opacity: 1 }

const ITEM: Variants = {
  hidden: HIDDEN,
  show: { ...SHOWN, transition: { duration: 0.2, ease: EASE } },
}

/** True inside a RevealGroup: a Reveal there is driven by the group's stagger instead of its own viewport check. */
const GroupCtx = createContext(false)

export interface RevealProps {
  children: ReactNode
  className?: string
  style?: CSSProperties
  /** Seconds to wait before the animation (default 0). */
  delay?: number
  /** Ignored since Wave 13 (the reveal is a plain fade). */
  y?: number
  id?: string
  role?: string
  'data-testid'?: string
}

/**
 * Fades its children in the first time they scroll into view (once, 200 ms).
 * Renders plain children at once when IntersectionObserver is missing (jsdom) or reduced motion is on.
 */
export function Reveal({ children, className, style, delay = 0, id, role, 'data-testid': testId }: RevealProps) {
  const on = useRevealEnabled()
  const inGroup = useContext(GroupCtx)
  const ref = useRef<HTMLDivElement>(null)
  // A leftover transform would still be a containing block for position: fixed children (chart fullscreen): clear it.
  const settle = () => {
    if (ref.current) {
      ref.current.style.filter = 'none'
      ref.current.style.transform = 'none' // a leftover transform would trap position: fixed children
    }
  }
  if (!on) {
    return (
      <div id={id} role={role} className={className} style={style} data-testid={testId}>
        {children}
      </div>
    )
  }
  if (inGroup) {
    return (
      <motion.div ref={ref} id={id} role={role} className={className} style={style} data-testid={testId} variants={ITEM} onAnimationComplete={settle}>
        {children}
      </motion.div>
    )
  }
  return (
    <motion.div
      ref={ref}
      id={id}
      role={role}
      className={className}
      style={style}
      data-testid={testId}
      onAnimationComplete={settle}
      initial={HIDDEN}
      whileInView={SHOWN}
      viewport={{ once: true, amount: 0.12, margin: '0px 0px -6% 0px' }}
      transition={{ duration: 0.2, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

export interface RevealGroupProps {
  children: ReactNode
  /** Classes of the container (put the grid / flex layout here). */
  className?: string
  style?: CSSProperties
  /** Seconds between children (default 0.05). */
  stagger?: number
  id?: string
  /** ARIA role of the container (for example "list"). */
  role?: string
  /** ARIA role of each wrapped child (for example "listitem"). */
  itemRole?: string
  'data-testid'?: string
}

/**
 * A container whose children reveal one after another (staggered, once) when it enters the viewport.
 * Each child is wrapped in a `min-w-0` item, so a grid keeps its columns. Children that are already `<Reveal>`s
 * are left alone and join the stagger.
 */
export function RevealGroup({ children, className, style, stagger = 0.05, id, role, itemRole, 'data-testid': testId }: RevealGroupProps) {
  const on = useRevealEnabled()
  const items = Children.toArray(children).map((c, i) =>
    isValidElement(c) && c.type === Reveal ? (
      c
    ) : (
      <Reveal key={isValidElement(c) && c.key != null ? c.key : i} role={itemRole} className="min-w-0 [&>*]:h-full">
        {c}
      </Reveal>
    ),
  )
  if (!on) {
    return (
      <div id={id} role={role} className={className} style={style} data-testid={testId}>
        {items}
      </div>
    )
  }
  return (
    <GroupCtx.Provider value={true}>
      <motion.div
        id={id}
        role={role}
        className={className}
        style={style}
        data-testid={testId}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.1, margin: '0px 0px -6% 0px' }}
        variants={{ hidden: {}, show: { transition: { staggerChildren: stagger } } }}
      >
        {items}
      </motion.div>
    </GroupCtx.Provider>
  )
}
