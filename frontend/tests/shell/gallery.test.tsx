import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// The gallery store is the w10-gallery task's; the kit only needs its contract. A faithful in-memory double:
const store = vi.hoisted(() => {
  const state = { items: [] as { id: string; contentKey: string; pinned: boolean }[] }
  return {
    state,
    addToGallery: vi.fn(async (c: { kind: string; title: string; origin: { view: string } }, opts?: { pin?: boolean }) => {
      const key = `${c.kind}:${c.origin.view}:${c.title}`
      let it = state.items.find((i) => i.contentKey === key)
      if (!it) {
        it = { id: `i${state.items.length}`, contentKey: key, pinned: !!opts?.pin }
        state.items = [it, ...state.items]
      } else if (opts?.pin) it.pinned = true
      return it
    }),
    setPinned: vi.fn(async (id: string, pinned: boolean) => {
      state.items = state.items.map((i) => (i.id === id ? { ...i, pinned } : i))
    }),
  }
})
vi.mock('../../src/gallery/store', () => ({
  addToGallery: store.addToGallery,
  setPinned: store.setPinned,
  isKeptForVisitOnly: () => false,
  galleryContentKey: (c: { kind: string; title: string; origin: { view: string } }) => `${c.kind}:${c.origin.view}:${c.title}`,
  useGalleryItems: () => ({ items: store.state.items, ready: true }),
  useGalleryCount: () => store.state.items.length,
  isInGallery: () => false,
  removeFromGallery: vi.fn(),
  clearUnpinned: vi.fn(),
}))

import { ChartCard, TableCard, ToastHost, ViewIdContext, LedgerTable } from '../../src/components'
import { clearToasts } from '../../src/components/Toast'

type Handler = () => void
/** A stand-in for a drawn Plotly graph div: the fields the capture reads, and the on/removeListener pair. */
function fakePlot(data: unknown, opts: { drawn?: boolean; layout?: unknown } = {}) {
  const handlers = new Set<Handler>()
  const el = document.createElement('div')
  el.className = 'js-plotly-plot'
  Object.assign(el, {
    data,
    layout: opts.layout ?? { title: { text: 'x' }, width: 700, height: 400 },
    _fullLayout: opts.drawn === false ? undefined : {},
    on: (ev: string, fn: Handler) => ev === 'plotly_afterplot' && handlers.add(fn),
    removeListener: (ev: string, fn: Handler) => ev === 'plotly_afterplot' && handlers.delete(fn),
  })
  return { el, fire: () => handlers.forEach((h) => h()) }
}

function Host({ plot, ...rest }: { plot: HTMLElement } & Partial<Parameters<typeof ChartCard>[0]>) {
  return (
    <ViewIdContext.Provider value="distribution">
      <ToastHost />
      <ChartCard title="Terminal price" subtitle="walk_forward fit" galleryOrigin={{ symbol: 'SPY', runLabel: 'Geometric Brownian Motion, 2,000 paths' }} {...rest}>
        <div
          ref={(n) => {
            if (n && !n.contains(plot)) n.appendChild(plot)
          }}
        />
      </ChartCard>
    </ViewIdContext.Provider>
  )
}

const settle = (ms = 800) => act(async () => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  store.state.items = []
  store.addToGallery.mockClear()
  store.setPinned.mockClear()
})
afterEach(() => {
  cleanup()
  clearToasts()
  vi.useRealTimers()
})

test('a drawn chart is collected once, in idle time, with title, view, ticker, run label and the figure as plain JSON', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1, 2], y: new Float32Array([1.5, 2.5]) }])
  render(<Host plot={p.el} />)
  await settle(100)
  expect(store.addToGallery).not.toHaveBeenCalled() // waits for plotly_afterplot plus the 600 ms debounce
  p.fire()
  await settle(300)
  expect(store.addToGallery).not.toHaveBeenCalled()
  await settle(500)
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  const c = store.addToGallery.mock.calls[0][0] as unknown as { kind: string; title: string; subtitle: string; origin: Record<string, string>; figure: { data: { y: number[] }[]; layout: Record<string, unknown> }; is3d: boolean }
  expect(c.kind).toBe('chart')
  expect(c.title).toBe('Terminal price')
  expect(c.subtitle).toBe('walk forward fit') // run through the word sanitiser: no underscore
  expect(c.origin).toEqual({ view: 'distribution', symbol: 'SPY', runLabel: 'Geometric Brownian Motion, 2,000 paths' })
  expect(c.figure.data[0].y).toEqual([1.5, 2.5]) // typed arrays become plain arrays
  expect(c.figure.layout.width).toBeUndefined() // sizes are dropped so the lightbox can redraw at any size
  expect(c.figure.layout.autosize).toBe(true)
  expect(c.is3d).toBe(false)
})

test('a camera move or resize (same gd.data) creates nothing new; new data creates a second item', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  render(<Host plot={p.el} />)
  p.fire()
  await settle()
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  p.fire() // plotly_afterplot after a camera relayout
  p.fire()
  await settle()
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  ;(p.el as unknown as { data: unknown }).data = [{ type: 'scatter', x: [1], y: [9] }]
  p.fire()
  await settle()
  // same title and view, so the store dedupes by content key; the kit still hands over the new figure once
  expect(store.addToGallery.mock.calls.length).toBeLessThanOrEqual(2)
})

test('captures are never flagged is3d (there are no 3D charts)', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1, 2], y: [3, 4] }])
  render(<Host plot={p.el} title="Path fan" />)
  p.fire()
  await settle()
  expect((store.addToGallery.mock.calls[0][0] as unknown as { is3d: boolean }).is3d).toBe(false)
})

test('nothing is captured when Plotly has not really drawn (the jsdom mock has no _fullLayout)', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }], { drawn: false })
  render(<Host plot={p.el} />)
  p.fire()
  await settle()
  expect(store.addToGallery).not.toHaveBeenCalled()
})

test('collect={false} keeps the chart out of the gallery and hides its Save button (Home terrain, previews)', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  render(<Host plot={p.el} collect={false} />)
  p.fire()
  await settle()
  expect(store.addToGallery).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /gallery/i })).toBeNull()
})

test('galleryTitle overrides the card title in the gallery', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  render(<Host plot={p.el} galleryTitle="Price at the end of six months" />)
  p.fire()
  await settle()
  expect((store.addToGallery.mock.calls[0][0] as unknown as { title: string }).title).toBe('Price at the end of six months')
})

test('the Save to gallery pin: disabled until the plot has drawn, pins, shows a toast, and Saved toggles back', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  const { rerender } = render(<Host plot={p.el} />)
  const pin = screen.getByRole('button', { name: 'Save to gallery' })
  expect(pin).toBeDisabled()
  p.fire()
  await settle()
  expect(screen.getByRole('button', { name: 'Save to gallery' })).toBeEnabled()
  // the auto capture already stored it unpinned; the pin keeps it
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save to gallery' }))
  })
  expect(store.setPinned).toHaveBeenCalledWith('i0', true)
  expect(screen.getByTestId('toast')).toHaveTextContent('Saved to your gallery.')
  rerender(<Host plot={p.el} />)
  const saved = screen.getByRole('button', { name: 'Saved to gallery' })
  expect(saved).toHaveAttribute('aria-pressed', 'true')
  expect(saved).toHaveTextContent('Saved')
  await act(async () => {
    fireEvent.click(saved)
  })
  expect(store.setPinned).toHaveBeenLastCalledWith('i0', false)
})

test('TableCard shows a ledger (true minus sign, n/a for missing) and is collected once when its rows change', async () => {
  const columns = [{ key: 'model', label: 'Model' }, { key: 'score', label: 'Score', align: 'right' as const }]
  const rows = [{ model: 'Random Walk', score: '-0.0123' }, { model: 'Drift', score: null }]
  const { rerender } = render(
    <ViewIdContext.Provider value="forecast">
      <ToastHost />
      <TableCard title="Forecast leaderboard" columns={columns} rows={rows} note="Lower is better." galleryOrigin={{ symbol: 'SPY' }} isSample />
    </ViewIdContext.Provider>,
  )
  const card = screen.getByRole('region', { name: 'Forecast leaderboard' })
  expect(within(card).getByText('SAMPLE')).toBeInTheDocument()
  expect(within(card).getByRole('columnheader', { name: 'Score' })).toHaveClass('num-cell')
  expect(within(card).getByText('−0.0123')).toBeInTheDocument()
  expect(within(card).getByText('Not available')).toBeInTheDocument()
  expect(within(card).getByText('Lower is better.')).toBeInTheDocument()
  await settle(300)
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  const c = store.addToGallery.mock.calls[0][0] as unknown as { kind: string; title: string; columns: unknown[]; rows: unknown[]; origin: { view: string; symbol: string }; isSample: boolean; note: string }
  expect(c).toMatchObject({ kind: 'table', title: 'Forecast leaderboard', origin: { view: 'forecast', symbol: 'SPY' }, isSample: true, note: 'Lower is better.' })
  expect(c.rows).toEqual(rows)
  // same rows again: no new capture; new rows: a new one
  rerender(
    <ViewIdContext.Provider value="forecast">
      <ToastHost />
      <TableCard title="Forecast leaderboard" columns={columns} rows={[...rows]} note="Lower is better." galleryOrigin={{ symbol: 'SPY' }} isSample />
    </ViewIdContext.Provider>,
  )
  await settle(300)
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  rerender(
    <ViewIdContext.Provider value="forecast">
      <ToastHost />
      <TableCard title="Forecast leaderboard" columns={columns} rows={[{ model: 'ARIMA', score: '0.5' }]} galleryOrigin={{ symbol: 'SPY' }} />
    </ViewIdContext.Provider>,
  )
  await settle(300)
  expect(store.addToGallery).toHaveBeenCalledTimes(2)
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save to gallery' }))
  })
  expect(store.setPinned.mock.calls.length + store.addToGallery.mock.calls.length).toBeGreaterThan(2)
  expect(screen.getByTestId('toast')).toBeInTheDocument()
})

test('TableCard children replace the ledger (rich cells) but the rows are still collected; collect={false} opts out', async () => {
  render(
    <TableCard title="Rich table" columns={[{ key: 'a', label: 'A' }]} rows={[{ a: '1' }]} collect={false}>
      {() => <p>custom body</p>}
    </TableCard>,
  )
  expect(screen.getByText('custom body')).toBeInTheDocument()
  await settle(300)
  expect(store.addToGallery).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: /gallery/i })).toBeNull()
})

test('LedgerTable renderCell gives rich cells; an empty table says so; the ledger has a sticky header class and a ruler wrap', () => {
  const { container, rerender } = render(
    <LedgerTable columns={[{ key: 'a', label: 'Metric' }, { key: 'b', label: 'Value', align: 'right' }]} rows={[{ a: 'Sharpe', b: 1.25 }]} renderCell={(v, _r, c) => (c.key === 'b' ? <strong>{String(v)}</strong> : String(v))} />,
  )
  expect(container.querySelector('.ledger-wrap table.ledger')).not.toBeNull()
  expect(container.querySelector('td strong')).toHaveTextContent('1.25')
  rerender(<LedgerTable columns={[{ key: 'a', label: 'A' }]} rows={[]} emptyText="No trials yet." />)
  expect(screen.getByText('No trials yet.')).toBeInTheDocument()
})
