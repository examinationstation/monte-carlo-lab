import { motion } from 'framer-motion'
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useMotionPrefs } from './prefs'
import { EASE, MOTION } from './tokens'

export interface ViewSwapProps {
  /** Changing this key swaps the content (for example 'fan', 'paths', 'histogram'). */
  viewKey: string
  children: ReactNode
  /** Fixed minimum height in px. Without it the height of the outgoing content is held during the swap. */
  height?: number
  className?: string
}

/**
 * Shows `children` under `viewKey`. When the key changes, the new content fades in with a 6 px slide (MOTION.base,
 * ease in out). The container keeps the outgoing height for the length of the swap, so the card never jumps.
 * Under reduced motion or in tests the swap is instant.
 */
export function ViewSwap({ viewKey, children, height, className }: ViewSwapProps) {
  const { enabled } = useMotionPrefs()
  const wrap = useRef<HTMLDivElement>(null)
  const lastHeight = useRef(0)
  const prevKey = useRef(viewKey)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Runs after the DOM update and before paint, so a held minimum height is in place before the new content shows.
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const changed = prevKey.current !== viewKey
    prevKey.current = viewKey
    if (changed && enabled && height == null && lastHeight.current > 0) {
      el.style.minHeight = `${lastHeight.current}px`
      clearTimeout(holdTimer.current)
      holdTimer.current = setTimeout(() => {
        el.style.minHeight = ''
        holdTimer.current = undefined
        lastHeight.current = el.offsetHeight
      }, MOTION.base)
      return
    }
    if (holdTimer.current === undefined) lastHeight.current = el.offsetHeight
  })

  useLayoutEffect(() => () => clearTimeout(holdTimer.current), [])

  const style: CSSProperties | undefined = height != null ? { minHeight: height } : undefined
  return (
    <div ref={wrap} className={className} style={style} data-view-key={viewKey}>
      {enabled ? (
        <motion.div
          key={viewKey}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION.base / 1000, ease: [...EASE.inOut] as [number, number, number, number] }}
        >
          {children}
        </motion.div>
      ) : (
        <div key={viewKey}>{children}</div>
      )}
    </div>
  )
}
