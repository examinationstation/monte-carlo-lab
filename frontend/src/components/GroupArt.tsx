import { paletteForGroup, rgba } from './backdrop/hues'
import type { ViewGroup } from '../views/meta'

/**
 * A quiet gradient wash in the nav group's hue (Wave 11 replaces the Wave 10 art scenes). Decorative only (aria-hidden):
 * no axes, labels, numbers or shapes. The mega menu previews, page headers and Home's journey cards use it.
 * `seed` is accepted for compatibility and ignored; `className` positions and sizes the wash.
 */
export function GroupArt({ group, className = '', testId = 'group-art' }: { group: ViewGroup; className?: string; seed?: string; testId?: string }) {
  const [a, b] = paletteForGroup(group)
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      data-group={group}
      className={className}
      style={{
        background: `radial-gradient(70% 120% at 100% 0%, ${rgba(a, 0.22)}, transparent 70%), radial-gradient(60% 110% at 0% 100%, ${rgba(b, 0.12)}, transparent 70%)`,
      }}
    />
  )
}
