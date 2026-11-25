import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  react: vi.fn(),
  purge: vi.fn(),
  resize: vi.fn(),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, relayout: vi.fn(), downloadImage: vi.fn(), Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { disarmGlRecovery, safePurge, specNeedsGl, usePlotly } from '../../src/charts/usePlotly'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

/** A fake Plotly gl3d scene whose recoverContext reproduces the real crash: it reads glplot.gl after destroy. */
function fakeScene() {
  const scene = { glplot: { gl: {} } as { gl: unknown } | null, recoverContext: () => scene.glplot!.gl }
  return scene
}

it('disarmGlRecovery replaces recoverContext on every scene so a purge cannot crash a recovery loop', () => {
  const el = document.createElement('div') as HTMLDivElement & { _fullLayout?: unknown }
  const a = fakeScene()
  const b = fakeScene()
  el._fullLayout = { scene: { _scene: a }, scene2: { _scene: b }, xaxis: {} }
  a.glplot = null // destroyed
  expect(() => a.recoverContext()).toThrow(/gl/) // the Plotly behaviour that crashed
  disarmGlRecovery(el)
  expect(() => a.recoverContext()).not.toThrow()
  expect(() => b.recoverContext()).not.toThrow()
  expect(() => disarmGlRecovery(null)).not.toThrow()
  expect(() => disarmGlRecovery(document.createElement('div'))).not.toThrow()
})

it('safePurge never throws, even when Plotly.purge does', () => {
  const el = document.createElement('div')
  const P = { purge: vi.fn(() => { throw new Error("Cannot read properties of null (reading 'gl')") }) }
  expect(() => safePurge(P as never, el)).not.toThrow()
  expect(P.purge).toHaveBeenCalled()
})

it('specNeedsGl recognises gl traces only', () => {
  expect(specNeedsGl({ data: [{ type: 'surface' }], layout: {} })).toBe(true)
  expect(specNeedsGl({ data: [{ type: 'scatter' }, { type: 'scatter3d' }], layout: {} })).toBe(true)
  expect(specNeedsGl({ data: [{ type: 'heatmap' }, { type: 'scatter' }], layout: {} })).toBe(false)
})

function Chart({ show }: { show: boolean }) {
  const { ref } = usePlotly(() => (show ? { data: [{ type: 'surface', z: [[1]] }], layout: {} } : null), [show])
  return <div ref={ref} style={{ width: 100, height: 100 }} />
}

it('hook: after a gl draw the scene recovery is disarmed, and unmounting while it is "recovering" does not throw', async () => {
  const scene = fakeScene()
  mocks.react.mockImplementation((el: HTMLElement & { _fullLayout?: unknown }) => {
    el._fullLayout = { scene: { _scene: scene } }
    return Promise.resolve(el)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  const { unmount, rerender } = render(<Chart show />)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  expect(mocks.react).toHaveBeenCalled()
  scene.glplot = null // Plotly destroyed the scene
  expect(() => scene.recoverContext()).not.toThrow() // would throw "reading 'gl'" before the fix
  rerender(<Chart show={false} />)
  await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
  expect(() => unmount()).not.toThrow()
})
