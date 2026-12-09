import { Children, cloneElement, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { useMotionPrefs } from './prefs'
import { MOTION } from './tokens'

export interface StaggerItemProps {
  children: ReactNode
  as?: 'div' | 'li'
  className?: string
  /** Position in the group (set by Stagger). Items past the sixth share the sixth delay. */
  index?: number
  /** Step between items in ms (set by Stagger, default MOTION.stagger). */
  step?: number
  /** Internal: whether to animate (set by Stagger). Defaults to useMotionPrefs(). */
  animate?: boolean
}

/** One item of a Stagger. It fades and rises in with the `.reveal-item` class, delayed by its index. */
export function StaggerItem({ children, as = 'div', className, index = 0, step = MOTION.stagger, animate }: StaggerItemProps) {
  const prefs = useMotionPrefs()
  const on = animate ?? prefs.enabled
  const Tag = as
  if (!on) return <Tag className={['min-w-0', className].filter(Boolean).join(' ')}>{children}</Tag>
  const delay = Math.min(index, MOTION.staggerMax - 1) * step
  const style = { '--reveal-delay': `${delay}ms` } as CSSProperties
  return (
    <Tag className={['reveal-item min-w-0', className].filter(Boolean).join(' ')} style={style}>
      {children}
    </Tag>
  )
}

export interface StaggerProps {
  children: ReactNode
  /** The container element (default div). A `ul` wraps its items in `li`. */
  as?: 'div' | 'ul' | 'section'
  className?: string
  /** Step between items in ms (default MOTION.stagger, 40). */
  step?: number
  /** Items reveal once per mount; this is always the case, so the prop is accepted for compatibility and has no effect. */
  once?: boolean
  'data-testid'?: string
  testId?: string
}

/**
 * Reveals its children one after another, once per mount (never again on re-render). At most MOTION.staggerMax items
 * stagger; the rest appear with the sixth. Under reduced motion, in tests or with html[data-motion="off"] every item
 * shows at once with no animation class.
 */
export function Stagger({ children, as = 'div', className, step = MOTION.stagger, testId, 'data-testid': dataTestId }: StaggerProps) {
  const { enabled } = useMotionPrefs()
  const Tag = as
  const itemAs = as === 'ul' ? 'li' : 'div'
  const items = Children.toArray(children).map((child, i) => {
    if (isValidElement(child) && child.type === StaggerItem) {
      return cloneElement(child as ReactElement<StaggerItemProps>, { index: i, step, animate: enabled, as: (child.props as StaggerItemProps).as ?? itemAs })
    }
    return (
      <StaggerItem key={isValidElement(child) && child.key != null ? child.key : i} index={i} step={step} animate={enabled} as={itemAs}>
        {child}
      </StaggerItem>
    )
  })
  return (
    <Tag className={className} data-testid={dataTestId ?? testId}>
      {items}
    </Tag>
  )
}
