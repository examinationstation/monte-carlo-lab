import type { ComponentType } from 'react'
import * as charts from '../charts'

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyChart = ComponentType<any>

function missing(name: string): AnyChart {
  return function MissingChart() {
    return (
      <div className="p-6 text-center text-sm" style={{ color: 'var(--text-dim)' }} data-testid={`chart-missing-${name}`}>
        {name} is not available yet.
      </div>
    )
  }
}

const cache = new Map<string, AnyChart>()

/**
 * Resolve a chart component by name from src/charts. Falls back to a placeholder when the chart
 * builder has not exported it yet, so views never fail to build on a missing export.
 */
export function chart(name: string): AnyChart {
  let c = cache.get(name)
  if (!c) {
    c = ((charts as unknown as Record<string, AnyChart | undefined>)[name] ?? missing(name)) as AnyChart
    cache.set(name, c)
  }
  return c
}
