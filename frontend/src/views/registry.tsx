import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { Skeleton } from '../components/Feedback'
import { SectionScope } from '../components/motion/Section'
import { ViewIdContext } from '../components/viewContext'
import SimulateRoute from './simulate/index'
import { VIEWS, type ViewId } from './meta'

export { VIEWS, VIEW_BY_ID, VIEW_GROUPS, GROUP_INFO, viewForShortcut, viewShortcut } from './meta'
export { useCurrentViewId } from '../components/viewContext'
export type { ViewId, ViewMeta, ViewGroup } from './meta'
/** Home is the landing view. `#/simulate` etc. keep working. */
export const DEFAULT_VIEW: ViewId = 'home'

export const isViewId = (s: string): s is ViewId => VIEWS.some((v) => v.id === s)

/** One lazy chunk per view. Simulate stays bundled eagerly (the app's main working view). */
const loaders: Record<Exclude<ViewId, 'simulate'>, () => Promise<{ default: ComponentType }>> = {
  home: () => import('./home/index'),
  distribution: () => import('./distribution/index'),
  compare: () => import('./compare/index'),
  forecast: () => import('./forecast/index'),
  backtest: () => import('./backtest/index'),
  optimiser: () => import('./optimiser/index'),
  gallery: () => import('./gallery/index'),
  regime: () => import('./regime/index'),
  convergence: () => import('./convergence/index'),
  history: () => import('./history/index'),
  console: () => import('./console/index'),
}

const lazyViews = {
  simulate: SimulateRoute,
  ...Object.fromEntries(Object.entries(loaders).map(([id, load]) => [id, lazy(load)])),
} as unknown as Record<ViewId, ComponentType>

function ViewSlot({ id, active }: { id: ViewId; active: boolean }) {
  const View = lazyViews[id]
  useEffect(() => {
    if (!active) return
    // Charts laid out while hidden need a nudge (usePlotly also has a ResizeObserver).
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    return () => cancelAnimationFrame(raf)
  }, [active])
  return (
    <div
      data-view={active ? id : undefined}
      data-hidden-view={active ? undefined : id}
      hidden={!active}
      aria-hidden={active ? undefined : true}
      inert={!active}
      style={active ? undefined : { display: 'none' }}
      className={`view-enter flex min-w-0 flex-col gap-4`}
    >
      {/* One section scope per view: <Section> blocks register here and the page header lists them in its Jump to menu. */}
      <ViewIdContext.Provider value={id}>
        <SectionScope active={active}>
          <Suspense fallback={<Skeleton lines={4} height={48} label="Loading view" />}>
            <View />
          </Suspense>
        </SectionScope>
      </ViewIdContext.Provider>
    </div>
  )
}

/** Every visited view stays mounted (results and running jobs survive tab switches); inactive ones are hidden and inert. */
export function ViewHost({ id }: { id: ViewId }) {
  const [visited, setVisited] = useState<ViewId[]>([id])
  const all = visited.includes(id) ? visited : [...visited, id]
  useEffect(() => {
    setVisited((v) => (v.includes(id) ? v : [...v, id]))
  }, [id])
  return (
    <>
      {all.map((v) => (
        <ViewSlot key={v} id={v} active={v === id} />
      ))}
    </>
  )
}
