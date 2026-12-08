import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ react: vi.fn(), purge: vi.fn(), resize: vi.fn(), relayout: vi.fn(() => Promise.resolve()), restyle: vi.fn(() => Promise.resolve()) }))
vi.mock('plotly.js-dist-min', () => {
  const api = { react: mocks.react, purge: mocks.purge, relayout: mocks.relayout, restyle: mocks.restyle, downloadImage: vi.fn(), Plots: { resize: mocks.resize } }
  return { default: api, ...api }
})

import { GL_MAX_RETRIES, loadPlotly, plotlyIfLoaded, usePlotly } from '../../src/charts/usePlotly'

let hidden = false
let roCallbacks: Array<() => void> = []
const builds: boolean[] = []

class FakeRO {
  constructor(cb: () => void) {
    roCallbacks.push(cb)
  }
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  hidden = false
  roCallbacks = []
  builds.length = 0
  mocks.react.mockImplementation(() => Promise.resolve())
  vi.stubGlobal('ResizeObserver', FakeRO)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Chrome') // pretend there is real layout
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => (hidden ? [] : [{}]) as never)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => (hidden ? 0 : 400))
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => (hidden ? 0 : 300))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => null } as never)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const fireRO = async () => {
  roCallbacks.forEach((cb) => cb())
  await wait(40) // requestAnimationFrame + settled()
}

function Chart() {
  const { ref, webgl } = usePlotly((gl) => { builds.push(gl); return { data: [{ type: gl ? 'scattergl' : 'scatter', x: [1], y: [1] }], layout: {} } }, [])
  return <div ref={ref} data-webgl={String(webgl)} />
}

it('releases the WebGL context when its view is hidden and redraws when it is visible again', async () => {
  render(<Chart />)
  await wait(30)
  expect(mocks.react).toHaveBeenCalledTimes(1)
  hidden = true
  await fireRO()
  expect(mocks.purge).toHaveBeenCalledTimes(1) // context released while hidden
  hidden = false
  await fireRO()
  await wait(30)
  expect(mocks.react).toHaveBeenCalledTimes(2) // drawn again, with GL
  expect(builds.every(Boolean)).toBe(true)
})

it('a lost context is retried with a fresh draw instead of falling back to SVG for good', async () => {
  const { container } = render(<Chart />)
  await wait(30)
  const el = container.firstChild as HTMLElement
  el.dispatchEvent(new Event('webglcontextlost'))
  await wait(400)
  expect(mocks.purge).toHaveBeenCalled()
  expect(mocks.react.mock.calls.length).toBeGreaterThanOrEqual(2)
  expect(el.dataset.webgl).toBe('true')
  expect(builds.every(Boolean)).toBe(true)
})

it('only after repeated losses does it fall back to SVG', async () => {
  const { container } = render(<Chart />)
  await wait(30)
  const el = container.firstChild as HTMLElement
  for (let i = 0; i <= GL_MAX_RETRIES; i++) {
    el.dispatchEvent(new Event('webglcontextlost'))
    await wait(400)
  }
  expect(el.dataset.webgl).toBe('false')
  expect(builds[builds.length - 1]).toBe(false)
})

it('a failed draw on a visible element retries GL first', async () => {
  mocks.react.mockImplementationOnce(() => Promise.reject(new Error('context creation failed')))
  const { container } = render(<Chart />)
  await wait(500)
  expect(mocks.react.mock.calls.length).toBe(2)
  expect((container.firstChild as HTMLElement).dataset.webgl).toBe('true')
})

it('a hidden gl figure is not drawn at all until it is visible', async () => {
  hidden = true
  render(<Chart />)
  await wait(30)
  expect(mocks.react).not.toHaveBeenCalled()
  hidden = false
  await fireRO()
  await wait(30)
  expect(mocks.react).toHaveBeenCalledTimes(1)
})

it("relayout/restyle/resize on a div with no live plot do nothing (no '_guiEditing' page error)", async () => {
  await loadPlotly()
  const P = plotlyIfLoaded()!
  const dead = document.createElement('div')
  await P.relayout(dead, { a: 1 })
  await P.restyle(dead, { x: [[1]] }, 0)
  await P.Plots.resize(dead)
  expect(mocks.relayout).not.toHaveBeenCalled()
  expect(mocks.restyle).not.toHaveBeenCalled()
  expect(mocks.resize).not.toHaveBeenCalled()
  const live = Object.assign(document.createElement('div'), { _fullLayout: {} })
  await P.relayout(live, { a: 1 })
  await P.Plots.resize(live)
  expect(mocks.relayout).toHaveBeenCalledTimes(1)
  expect(mocks.resize).toHaveBeenCalledTimes(1)
})
