import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const store = vi.hoisted(() => ({
  addToGallery: vi.fn(async (c: { kind: string; title: string; subtitle?: string }) => ({ id: `${c.title}|${c.subtitle ?? ''}` })),
  visitOnly: false,
}))
vi.mock('../../src/gallery/store', () => ({
  addToGallery: store.addToGallery,
  setPinned: vi.fn(),
  isKeptForVisitOnly: () => store.visitOnly,
  galleryContentKey: (c: { kind: string; title: string; subtitle?: string }) => `${c.kind}:${c.title}:${c.subtitle ?? ''}`,
  useGalleryItems: () => ({ items: [], ready: true }),
  useGalleryCount: () => 0,
  isInGallery: () => false,
  removeFromGallery: vi.fn(),
  clearUnpinned: vi.fn(),
}))

import { ChartCard, Dialog, ToastHost, ViewIdContext } from '../../src/components'
import { clearToasts } from '../../src/components/Toast'

type Handler = () => void
function fakePlot(data: unknown) {
  const handlers = new Set<Handler>()
  const el = document.createElement('div')
  el.className = 'js-plotly-plot'
  Object.assign(el, {
    data,
    layout: { title: { text: 'x' } },
    _fullLayout: {},
    on: (ev: string, fn: Handler) => ev === 'plotly_afterplot' && handlers.add(fn),
    removeListener: (ev: string, fn: Handler) => ev === 'plotly_afterplot' && handlers.delete(fn),
  })
  return { el, fire: () => handlers.forEach((h) => h()) }
}

const settle = (ms = 800) => act(async () => void vi.advanceTimersByTime(ms))

beforeEach(() => {
  vi.useFakeTimers()
  store.addToGallery.mockClear()
  store.visitOnly = false
})
afterEach(() => {
  cleanup()
  clearToasts()
  vi.useRealTimers()
})

test('A4-3: one Escape closes only the topmost layer (a dialog over a fullscreen chart)', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  function Host() {
    const [dlg, setDlg] = useState(false)
    return (
      <ViewIdContext.Provider value="simulate">
        <ChartCard title="Layered chart">
          <div ref={(n) => { if (n && !n.contains(p.el)) n.appendChild(p.el) }} />
        </ChartCard>
        <button onClick={() => setDlg(true)}>open dialog</button>
        {dlg && <Dialog onClose={() => setDlg(false)} label="Palette"><button>inside</button></Dialog>}
      </ViewIdContext.Provider>
    )
  }
  render(<Host />)
  fireEvent.click(screen.getByRole('button', { name: /fullscreen/i }))
  expect(screen.getByRole('button', { name: /exit fullscreen/i })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'open dialog' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('button', { name: /exit fullscreen/i })).toBeInTheDocument() // still fullscreen
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByRole('button', { name: /exit fullscreen/i })).toBeNull()
})

test('A4-6: a changed title on the same drawn data is captured again', async () => {
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  const Host = ({ title }: { title: string }) => (
    <ViewIdContext.Provider value="simulate">
      <ChartCard title={title}>
        <div ref={(n) => { if (n && !n.contains(p.el)) n.appendChild(p.el) }} />
      </ChartCard>
    </ViewIdContext.Provider>
  )
  const { rerender } = render(<Host title="First title" />)
  p.fire()
  await settle()
  expect(store.addToGallery).toHaveBeenCalledTimes(1)
  rerender(<Host title="Second title" />)
  await settle()
  p.fire()
  await settle()
  expect(store.addToGallery.mock.calls.map((c) => (c[0] as { title: string }).title)).toContain('Second title')
})

test('A4-5: when the browser could not store it, the save toast says so', async () => {
  store.visitOnly = true
  const p = fakePlot([{ type: 'scatter', x: [1], y: [1] }])
  render(
    <ViewIdContext.Provider value="simulate">
      <ToastHost />
      <ChartCard title="Unstorable">
        <div ref={(n) => { if (n && !n.contains(p.el)) n.appendChild(p.el) }} />
      </ChartCard>
    </ViewIdContext.Provider>,
  )
  p.fire()
  await settle()
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save to gallery' })))
  expect(screen.getByTestId('toast')).toHaveTextContent(/this visit only/i)
})
