import { useEffect, useRef } from 'react'
import { scrollState, subscribeScroll } from './scroll'

/** A thin gradient bar fixed at the top of the window showing how far the page has scrolled. */
export function ScrollProgress() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = () => {
      const el = ref.current
      if (!el) return
      const p = Math.min(1, Math.max(0, scrollState.y / scrollState.max))
      el.style.transform = `scaleX(${p})`
      el.style.opacity = scrollState.y > 4 ? '1' : '0'
    }
    f()
    return subscribeScroll(f)
  }, [])
  return (
    <div aria-hidden="true" data-testid="scroll-progress" className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-[3px]">
      <div ref={ref} className="h-full origin-left" style={{ transform: 'scaleX(0)', opacity: 0, background: 'var(--grad)', boxShadow: '0 0 12px var(--accent-1)', transition: 'opacity 160ms ease' }} />
    </div>
  )
}
