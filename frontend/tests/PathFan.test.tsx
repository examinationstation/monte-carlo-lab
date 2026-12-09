import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  react: vi.fn(() => Promise.resolve()),
  restyle: vi.fn(() => Promise.resolve()),
  purge: vi.fn(),
  downloadImage: vi.fn(() => Promise.resolve('')),
  resize: vi.fn(),
}))

vi.mock('plotly.js-dist-min', () => {
  const api = {
    react: mocks.react,
    restyle: mocks.restyle,
    purge: mocks.purge,
    downloadImage: mocks.downloadImage,
    Plots: { resize: mocks.resize },
  }
  return { default: api, ...api }
})

import { PathFan, quantilesToCsv, makeSampleFan } from '../src/charts'

function setWebGL(available: boolean) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => (available ? ({} as unknown) : null)) as unknown as HTMLCanvasElement['getContext'],
  )
}

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockClear())
  setWebGL(true)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lastData = (): any[] => (mocks.react.mock.calls.at(-1) as any)[1]

describe('PathFan', () => {
  it('renders ONE scattergl path-cloud trace with null separators, plus band traces', () => {
    const nPaths = 40
    const horizon = 30
    const fan = makeSampleFan(nPaths, horizon, 3)
    render(<PathFan {...fan} />)
    expect(mocks.react).toHaveBeenCalledTimes(1)
    const data = lastData()
    const gl = data.filter((t) => t.type === 'scattergl')
    expect(gl).toHaveLength(1)
    expect(gl[0].x).toHaveLength(nPaths * (horizon + 1) + (nPaths - 1))
    expect(gl[0].y).toHaveLength(gl[0].x.length)
    expect(gl[0].x.filter((v: unknown) => v === null)).toHaveLength(nPaths - 1)
    expect(gl[0].hoverinfo).toBe('skip')
    const names = data.map((t) => t.name)
    for (const k of ['p01', 'p05', 'p25', 'p50', 'p75', 'p95', 'p99', 'history']) expect(names).toContain(k)
    expect(data.find((t) => t.name === 'p05').fill).toBe('tonexty')
    expect(data.find((t) => t.name === 'p25').fill).toBe('tonexty')
    expect(names).toContain('Target')
    expect(names).toContain('Stop')
  })

  it('falls back to scatter and shows a banner when WebGL is unavailable', () => {
    setWebGL(false)
    render(<PathFan {...makeSampleFan(10, 10)} />)
    const data = lastData()
    expect(data.some((t) => t.type === 'scattergl')).toBe(false)
    expect(data[0].type).toBe('scatter')
    expect(screen.getByRole('status')).toHaveTextContent(/WebGL unavailable/i)
  })

  it('shows an empty state and does not call Plotly.react with no data', () => {
    render(<PathFan futureDates={[]} quantiles={{}} paths={[]} />)
    expect(screen.getByText('No simulation yet')).toBeInTheDocument()
    expect(mocks.react).not.toHaveBeenCalled()
  })

  it('quantilesToCsv has a sorted header and correct first row', () => {
    const csv = quantilesToCsv(['2024-01-02', '2024-01-03'], {
      p95: [110, 120],
      p01: [90, 80],
      p50: [100, 101],
    })
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('date,p01,p50,p95')
    expect(lines[1]).toBe('2024-01-02,90,100,110')
    expect(lines).toHaveLength(3)
  })

  it('renders SAMPLE badge only when isSample', () => {
    const fan = makeSampleFan(5, 5)
    const { rerender } = render(<PathFan {...fan} isSample />)
    expect(screen.getByText('SAMPLE')).toBeInTheDocument()
    rerender(<PathFan {...fan} isSample={false} />)
    expect(screen.queryByText('SAMPLE')).toBeNull()
  })

  it('purges Plotly on unmount (once the first draw has settled)', async () => {
    const { unmount } = render(<PathFan {...makeSampleFan(5, 5)} />)
    mocks.purge.mockClear()
    unmount()
    await waitFor(() => expect(mocks.purge).toHaveBeenCalled())
  })

  it('unmounting mid-draw defers purge until the draw settles and nothing touches the plot after purge', async () => {
    let finish: () => void = () => undefined
    mocks.react.mockImplementationOnce(() => new Promise<void>((res) => { finish = res }) as never)
    const order: string[] = []
    mocks.purge.mockImplementation((() => { order.push('purge') }) as never)
    mocks.resize.mockImplementation((() => { order.push('resize') }) as never)
    const { unmount } = render(<PathFan {...makeSampleFan(5, 5)} />)
    unmount()
    await new Promise((r) => setTimeout(r, 20))
    expect(order).toEqual([]) // draw still in flight: no purge yet
    finish()
    await waitFor(() => expect(order).toEqual(['purge']))
    await new Promise((r) => setTimeout(r, 30))
    expect(order).toEqual(['purge']) // no resize or other call after purge
    expect(mocks.react).toHaveBeenCalledTimes(1)
    mocks.purge.mockReset()
    mocks.resize.mockReset()
  })

  it('awkward input: single path, quantiles only, no history', () => {
    render(<PathFan futureDates={['2024-01-02']} quantiles={{ p50: [100] }} paths={[[100]]} />)
    const gl = lastData().filter((t) => t.type === 'scattergl')
    expect(gl[0].x).toHaveLength(1)
    const { unmount } = render(<PathFan futureDates={['a', 'b']} quantiles={{ p50: [1, 2] }} paths={[]} />)
    unmount()
  })

  it('animate: starts with truncated cloud, restyles, ends with full react', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      return setTimeout(() => cb(performance.now() + 5000), 0) as unknown as number
    })
    render(<PathFan {...makeSampleFan(5, 10)} animate />)
    expect(lastData()[0].x).toHaveLength(5 * 1 + 4)
    await new Promise((r) => setTimeout(r, 30))
    expect(mocks.react.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(lastData()[0].x).toHaveLength(5 * 11 + 4)
    raf.mockRestore()
  })

  it('draws the cloud first and faint, bands after with edges and fills', () => {
    render(<PathFan {...makeSampleFan(300, 20)} />)
    const data = lastData()
    expect(data[0].type).toBe('scattergl')
    expect(data[0].line.width).toBe(0.75)
    const a = parseFloat(data[0].line.color.split(',')[3])
    expect(a).toBeGreaterThanOrEqual(0.015)
    expect(a).toBeLessThanOrEqual(0.08)
    const names = data.map((t) => t.name)
    expect(names.indexOf('p05')).toBeGreaterThan(0)
    expect(names.indexOf('p50')).toBeGreaterThan(names.indexOf('p25'))
    expect(data.find((t) => t.name === 'p05').fillcolor).toContain('0.18')
    expect(data.find((t) => t.name === 'p25').fillcolor).toContain('0.3')
    expect(data.find((t) => t.name === 'p95').line.width).toBeGreaterThan(0)
    expect(data.find((t) => t.name === 'p50').hovertemplate).toContain('p50')
  })

  it('layer chips toggle trace visibility', () => {
    render(<PathFan {...makeSampleFan(10, 10)} />)
    expect(lastData()[0].visible).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Paths' }))
    expect(lastData()[0].visible).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '90% band' }))
    expect(lastData().find((t) => t.name === 'p05').visible).toBe(false)
    expect(lastData().find((t) => t.name === 'p50').visible).toBe(true)
  })

  it('joins history to t0 when dates differ', () => {
    render(<PathFan futureDates={['2024-01-05', '2024-01-06']} quantiles={{ p50: [100, 101] }} paths={[[100, 101]]} historyDates={['2024-01-03']} historyClose={[98]} />)
    const h = lastData().find((t) => t.name === 'history')
    expect(h.x).toEqual(['2024-01-03', '2024-01-05'])
    expect(h.y[1]).toBe(100)
  })

  it('layer chips use design tokens, never raw colours or the old cyan', () => {
    render(<PathFan {...makeSampleFan(10, 10)} />)
    const chip = screen.getByRole('button', { name: 'Paths' })
    expect(chip.className).not.toMatch(/cyan|violet|#[0-9a-fA-F]{3,8}|rgba?\(/)
  })
})
