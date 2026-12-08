import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  newPlot: vi.fn(async (el: HTMLElement) => el),
  purge: vi.fn(),
  downloadImage: vi.fn(async () => 'ok'),
  toImage: vi.fn(async () => 'data:image/png;base64,AAAA'),
}))
vi.mock('plotly.js-dist-min', () => {
  const api = { ...mocks, react: vi.fn(async (el: HTMLElement) => el), relayout: vi.fn(), restyle: vi.fn(), Plots: { resize: vi.fn() } }
  return { default: api, ...api }
})

import { resetGalleryState } from '../../src/gallery/internal/state'
import { addToGallery, useGalleryItems, type GalleryCapture } from '../../src/gallery/store'
import GalleryView from '../../src/views/gallery'
import { longDate, tableToCsv } from '../../src/views/gallery/format'
import { GALLERY_CSS } from '../../src/views/gallery/styles'

const chart = (title: string, view: 'simulate' | 'distribution' = 'simulate', symbol = 'SPY'): GalleryCapture => ({
  kind: 'chart',
  title,
  subtitle: 'A friendly subtitle',
  origin: { view, symbol, runLabel: 'Geometric Brownian Motion, 2,000 paths' },
  figure: { data: [{ type: 'scatter', x: [1, 2, 3], y: [1, 4, title.length] }], layout: { title: { text: title } } },
  is3d: false,
})
const table = (title: string, symbol = 'SPY'): GalleryCapture => ({
  kind: 'table',
  title,
  origin: { view: 'forecast', symbol },
  columns: [
    { key: 'model', label: 'Model' },
    { key: 'score', label: 'Score', align: 'right' },
    { key: 'note', label: 'Note' },
  ],
  rows: [
    { model: 'Random Walk', score: '−0.12', note: 'has, comma' },
    { model: 'Quote "q"', score: '0.55', note: null },
  ],
})

async function seed(...caps: GalleryCapture[]) {
  for (const c of caps) await act(async () => void (await addToGallery(c)))
}
async function show() {
  render(<GalleryView />)
  await screen.findByTestId('gallery-view')
  await act(async () => undefined)
}
const tiles = () => screen.queryAllByTestId('gallery-tile')
const titles = () => tiles().map((t) => within(t).getByRole('heading').textContent)

beforeEach(() => {
  resetGalleryState()
  window.sessionStorage.clear()
  window.location.hash = '#/gallery'
  mocks.newPlot.mockClear()
  mocks.purge.mockClear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('empty and hero', () => {
  test('shows the friendly empty state with buttons to the main views', async () => {
    await show()
    expect(screen.getByTestId('gallery-empty')).toHaveTextContent('Your gallery is empty')
    fireEvent.click(screen.getByRole('button', { name: 'Forecast Lab' }))
    expect(window.location.hash).toBe('#/forecast')
    fireEvent.click(screen.getByRole('button', { name: 'Backtest Studio' }))
    expect(window.location.hash).toBe('#/backtest')
    fireEvent.click(screen.getByRole('button', { name: 'Path Fan' }))
    expect(window.location.hash).toBe('#/simulate')
  })

  test('hero counts charts, tables and saved items', async () => {
    await seed(chart('One'), chart('Two'), table('Leaderboard'))
    await show()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Gallery')
    expect(screen.getByTestId('gallery-count-charts')).toHaveTextContent('2charts')
    expect(screen.getByTestId('gallery-count-tables')).toHaveTextContent('1table')
    expect(screen.getByTestId('gallery-count-saved')).toHaveTextContent('0saved')
  })
})

describe('plain look', () => {
  test('the header is a title and one line with the Research only chip, and the styles hold tokens only', async () => {
    await show()
    const hero = screen.getByTestId('gallery-hero')
    expect(within(hero).getByRole('heading', { level: 1 })).toHaveTextContent('Gallery')
    expect(hero).toHaveTextContent('Research only')
    expect(GALLERY_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|gradient|backdrop-filter|box-shadow|accent-2|violet/)
    expect(GALLERY_CSS).toMatch(/var\(--surface\)/)
    expect(GALLERY_CSS).toMatch(/var\(--border\)/)
  })

  test('tiles are plain interactive cards', async () => {
    await seed(chart('Alpha fan'))
    await show()
    expect(tiles()[0]).toHaveClass('card', 'card-interactive')
  })

  test('filters are Segmented radio groups with accessible names', async () => {
    await seed(chart('Alpha fan'))
    await show()
    for (const name of ['Show', 'View', 'Ticker']) expect(screen.getByRole('radiogroup', { name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear unsaved items' })).toBeInTheDocument()
  })
})

describe('filters', () => {
  test('kind, view, ticker, search and sort', async () => {
    await seed(chart('Alpha fan'), chart('Beta histogram', 'distribution', 'QQQ'), table('Gamma leaderboard'))
    await show()
    expect(titles()).toEqual(['Gamma leaderboard', 'Beta histogram', 'Alpha fan'])

    fireEvent.click(screen.getByRole('radio', { name: 'Prediction tables' }))
    expect(titles()).toEqual(['Gamma leaderboard'])
    fireEvent.click(screen.getByRole('radio', { name: 'Charts' }))
    expect(titles()).toEqual(['Beta histogram', 'Alpha fan'])

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'View' })).getByRole('radio', { name: 'Distribution' }))
    expect(titles()).toEqual(['Beta histogram'])
    fireEvent.click(screen.getByRole('radio', { name: 'Every view' }))

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Ticker' })).getByRole('radio', { name: 'SPY' }))
    expect(titles()).toEqual(['Alpha fan'])
    fireEvent.click(screen.getByRole('radio', { name: 'Every ticker' }))

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the gallery' }), { target: { value: 'histogram' } })
    expect(titles()).toEqual(['Beta histogram'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the gallery' }), { target: { value: 'geometric brownian' } })
    expect(titles()).toEqual(['Beta histogram', 'Alpha fan'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the gallery' }), { target: { value: 'zzzz' } })
    expect(screen.getByTestId('gallery-no-match')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show everything' }))
    expect(tiles()).toHaveLength(3)

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort order' }), { target: { value: 'oldest' } })
    expect(titles()).toEqual(['Alpha fan', 'Beta histogram', 'Gamma leaderboard'])
  })

  test('the Saved chip lists only saved items, and filters persist in the session', async () => {
    await seed(chart('Alpha fan'), chart('Beta fan'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Save Alpha fan' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Alpha fan from saved' })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('radio', { name: 'Saved' }))
    expect(titles()).toEqual(['Alpha fan'])
    expect(screen.getByTestId('gallery-pin-badge')).toHaveTextContent('Saved')
    cleanup()
    render(<GalleryView />)
    await act(async () => undefined)
    expect(titles()).toEqual(['Alpha fan'])
  })
})

describe('tiles', () => {
  test('captions use words: long date, view name, ticker, SAMPLE badge', async () => {
    await seed({ ...chart('Walk_forward results'), isSample: true } as GalleryCapture)
    await show()
    const tile = tiles()[0]
    expect(tile).toHaveTextContent('Walk forward results')
    expect(tile).toHaveTextContent('Path Fan')
    expect(tile).toHaveTextContent('SPY')
    expect(tile).toHaveTextContent('SAMPLE')
    const { items } = (() => {
      let r!: ReturnType<typeof useGalleryItems>
      function Probe() {
        r = useGalleryItems()
        return null
      }
      render(<Probe />)
      return r
    })()
    expect(tile).toHaveTextContent(longDate(items[0].createdAt))
    expect(tile.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(screen.getByTestId('gallery-view').textContent).not.toMatch(/_|[–—]/)
  })

  test('chart tiles without a thumbnail show a plain placeholder, table tiles a mini ledger', async () => {
    await seed({ ...chart('Terrain'), is3d: true } as GalleryCapture, table('Leaderboard'))
    await show()
    expect(screen.getAllByTestId('gallery-cover')).toHaveLength(1)
    expect(screen.getByText('Old format')).toBeInTheDocument()
    const t = tiles().find((x) => x.getAttribute('data-kind') === 'table')!
    expect(t).toHaveTextContent('Random Walk')
    expect(t).toHaveTextContent('−0.12')
  })
})

describe('lightbox', () => {
  test('opens as a modal dialog, draws live, steps with the arrow keys, closes with Escape and returns focus', async () => {
    await seed(chart('Alpha fan'), chart('Beta fan'))
    await show()
    const opener = screen.getByRole('button', { name: 'Open Beta fan' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = await screen.findByRole('dialog', { name: 'Beta fan' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.parentElement?.parentElement).toBe(document.body)
    await waitFor(() => expect(mocks.newPlot).toHaveBeenCalledTimes(1))
    const call = mocks.newPlot.mock.calls[0] as unknown as [HTMLElement, { x: number[] }[], Record<string, unknown>, Record<string, unknown>]
    expect(call[1][0].x).toEqual([1, 2, 3])
    expect(call[3]).toMatchObject({ displaylogo: false, showSendToCloud: false, showEditInChartStudio: false, responsive: true })
    expect(within(dialog).getByText('1 of 2')).toBeInTheDocument()
    expect(dialog.contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' })
    expect(await screen.findByRole('dialog', { name: 'Alpha fan' })).toBeInTheDocument()
    await waitFor(() => expect(mocks.newPlot).toHaveBeenCalledTimes(2))
    expect(mocks.purge.mock.calls.length).toBeGreaterThanOrEqual(1) // the first plot was purged before the second drew
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowRight' }) // at the end: stays
    expect(screen.getByRole('dialog', { name: 'Alpha fan' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }))
    expect(await screen.findByRole('dialog', { name: 'Beta fan' })).toBeInTheDocument()

    const purgesBefore = mocks.purge.mock.calls.length
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mocks.purge.mock.calls.length).toBeGreaterThan(purgesBefore)
    expect(document.activeElement).toBe(opener)
  })

  test('traps Tab inside the dialog', async () => {
    await seed(chart('Alpha fan'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Open Alpha fan' }))
    const dialog = await screen.findByRole('dialog')
    const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled])'))
    buttons[buttons.length - 1].focus()
    fireEvent.keyDown(buttons[buttons.length - 1], { key: 'Tab' })
    expect(dialog.contains(document.activeElement)).toBe(true)
  })

  test('Download image calls Plotly with a file name made of words', async () => {
    await seed(chart('Alpha fan'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Open Alpha fan' }))
    const btn = await screen.findByRole('button', { name: 'Download image' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    await waitFor(() => expect(mocks.downloadImage).toHaveBeenCalled())
    const opts = (mocks.downloadImage.mock.calls[0] as unknown as [HTMLElement, { filename: string; format: string }])[1]
    expect(opts.format).toBe('png')
    expect(opts.filename).toMatch(/^Alpha fan SPY \d{1,2} [A-Z][a-z]+ \d{4}$/)
  })

  test('shows a table in full and downloads it as CSV with a proper file name', async () => {
    await seed(table('Forecast leaderboard'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Open Forecast leaderboard' }))
    const dialog = await screen.findByRole('dialog')
    const ledger = within(dialog).getByTestId('gallery-ledger')
    expect(within(ledger).getAllByRole('row')).toHaveLength(3)
    expect(mocks.newPlot).not.toHaveBeenCalled()

    const blobs: Blob[] = []
    URL.createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b)
      return 'blob:test'
    })
    URL.revokeObjectURL = vi.fn()
    let name = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download table' }))
    const stamp = within(dialog).getByText(/\d{4}$/).textContent!
    expect(name).toBe(`Forecast leaderboard SPY ${stamp}.csv`)
    const text = await new Promise<string>((res) => {
      const fr = new FileReader()
      fr.onload = () => res(String(fr.result))
      fr.readAsText(blobs[0])
    })
    expect(text).toBe('Model,Score,Note\r\nRandom Walk,−0.12,"has, comma"\r\n"Quote ""q""",0.55,\r\n')
  })

  test('tableToCsv escapes quotes, commas and empty cells', () => {
    expect(tableToCsv({ columns: [{ key: 'a', label: 'A' }], rows: [{ a: 'x,"y"' }, { a: null }] })).toBe('A\r\n"x,""y"""\r\n\r\n')
  })

  test('Save and Unsave from the lightbox, and Open the view', async () => {
    await seed(chart('Alpha fan', 'distribution'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Open Alpha fan' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('button', { name: 'Unsave' })).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open the view' }))
    expect(window.location.hash).toBe('#/distribution')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  test('Delete asks first; Keep it cancels; Yes removes the item and moves on', async () => {
    await seed(chart('Alpha fan'), chart('Beta fan'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Open Beta fan' }))
    const dialog = await screen.findByRole('dialog', { name: 'Beta fan' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(within(dialog).getByText('Delete this item for good?')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(tiles()).toHaveLength(2)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, delete it' }))
    await waitFor(() => expect(titles()).toEqual(['Alpha fan']))
    expect(await screen.findByRole('dialog', { name: 'Alpha fan' })).toBeInTheDocument()
  })
})

describe('clear unsaved items', () => {
  test('asks first, then removes only unsaved items', async () => {
    await seed(chart('Alpha fan'), chart('Beta fan'))
    await show()
    fireEvent.click(screen.getByRole('button', { name: 'Save Alpha fan' }))
    await waitFor(() => expect(screen.getByTestId('gallery-count-saved')).toHaveTextContent('1saved'))
    fireEvent.click(screen.getByRole('button', { name: 'Clear unsaved items' }))
    const dialog = await screen.findByRole('dialog', { name: 'Clear unsaved items' })
    expect(dialog).toHaveTextContent('1 item')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep them' }))
    expect(tiles()).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Clear unsaved items' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Clear them' }))
    await waitFor(() => expect(titles()).toEqual(['Alpha fan']))
    expect(screen.getByTestId('gallery-note')).toHaveTextContent('Removed 1 unsaved item')
  })
})
