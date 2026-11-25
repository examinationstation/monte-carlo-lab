import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { Skeleton } from '../components/Feedback'
import SimulateRoute from './simulate/index'

export const VIEWS = [
  { id: 'simulate', label: 'Simulate' },
  { id: 'distribution', label: 'Distribution' },
  { id: 'compare', label: 'Compare' },
  { id: 'forecast', label: 'Forecast' },
  { id: 'backtest', label: 'Backtest' },
  { id: 'optimiser', label: 'Optimiser' },
  { id: 'regime', label: 'Regime' },
  { id: 'convergence', label: 'Convergence' },
  { id: 'history', label: 'History' },
  { id: 'console', label: 'Console' },
] as const

export type ViewId = (typeof VIEWS)[number]['id']
export const DEFAULT_VIEW: ViewId = 'simulate'

export const isViewId = (s: string): s is ViewId => VIEWS.some((v) => v.id === s)

/** One lazy chunk per view. Simulate is the default landing view, so it is bundled eagerly (no flash on first paint). */
const loaders: Record<Exclude<ViewId, 'simulate'>, () => Promise<{ default: ComponentType }>> = {
  distribution: () => import('./distribution/index'),
  compare: () => import('./compare/index'),
  forecast: () => import('./forecast/index'),
  backtest: () => import('./backtest/index'),
  optimiser: () => import('./optimiser/index'),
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
      className="flex flex-col gap-3"
    >
      <Suspense fallback={<Skeleton lines={4} height={48} label="Loading view" />}>
        <View />
      </Suspense>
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
