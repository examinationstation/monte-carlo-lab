import { cleanup } from '@testing-library/react'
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

import { safePurge, specNeedsGl } from '../../src/charts/usePlotly'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('safePurge never throws, even when Plotly.purge does', () => {
  const el = document.createElement('div')
  const P = { purge: vi.fn(() => { throw new Error("Cannot read properties of null (reading 'gl')") }) }
  expect(() => safePurge(P as never, el)).not.toThrow()
  expect(P.purge).toHaveBeenCalled()
})

it('specNeedsGl recognises gl traces only', () => {
  expect(specNeedsGl({ data: [{ type: 'scattergl' }], layout: {} })).toBe(true)
  expect(specNeedsGl({ data: [{ type: 'scatter' }, { type: 'scattergl' }], layout: {} })).toBe(true)
  expect(specNeedsGl({ data: [{ type: 'heatmap' }, { type: 'scatter' }], layout: {} })).toBe(false)
})
