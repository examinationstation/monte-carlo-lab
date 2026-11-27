import { Search, Sparkles, Trash } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Chip, Icon } from '../../components'
import { clearUnpinned, removeFromGallery, setPinned, useGalleryItems } from '../../gallery/store'
import type { GalleryItem } from '../../gallery/types'
import { GROUP_INFO, VIEW_BY_ID, type ViewId } from '../meta'
import { applyFilters, DEFAULT_FILTERS, isFiltered, loadFilters, saveFilters, viewName, type GalleryFilters, type KindFilter } from './filters'
import { plural } from './format'
import { Lightbox } from './Lightbox'
import { Modal } from './Modal'
import { GALLERY_CSS } from './styles'
import { Tile } from './Tile'

const KIND_CHIPS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'chart', label: 'Charts' },
  { id: 'table', label: 'Prediction tables' },
  { id: 'saved', label: 'Saved' },
]

const go = (view: ViewId) => {
  window.location.hash = `#/${view}`
}

function Hero({ charts, tables, saved }: { charts: number; tables: number; saved: number }) {
  return (
    <header className="gx-hero" data-testid="gallery-hero">
      <p className="gx-eyebrow" data-testid="gallery-eyebrow">{GROUP_INFO[VIEW_BY_ID.gallery.group].label}</p>
      <h1 className="gx-title">Your gallery</h1>
      <p className="gx-lede">
        Every chart and prediction table you make is kept here, right in your browser, so you can come back, compare and share what you found. Nothing leaves your computer.
      </p>
      <div className="gx-coins" aria-label="What is in your gallery">
        <span className="gx-coin" data-testid="gallery-count-charts"><b>{charts.toLocaleString('en-US')}</b><span>{charts === 1 ? 'chart' : 'charts'}</span></span>
        <span className="gx-coin" data-testid="gallery-count-tables"><b>{tables.toLocaleString('en-US')}</b><span>{tables === 1 ? 'table' : 'tables'}</span></span>
        <span className="gx-coin" data-testid="gallery-count-saved"><b>{saved.toLocaleString('en-US')}</b><span>saved</span></span>
      </div>
      <p className="gx-note">Research and education tool. Not investment advice.</p>
    </header>
  )
}

export default function GalleryView() {
  const { items, ready } = useGalleryItems()
  const [filters, setFilters] = useState<GalleryFilters>(loadFilters)
  const [openId, setOpenId] = useState<string | null>(null)
  const [clearing, setClearing] = useState(false)
  const [note, setNote] = useState('')
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => saveFilters(filters), [filters])
  const patch = useCallback((p: Partial<GalleryFilters>) => setFilters((f) => ({ ...f, ...p })), [])

  const counts = useMemo(
    () => ({
      charts: items.filter((i) => i.kind === 'chart').length,
      tables: items.filter((i) => i.kind === 'table').length,
      saved: items.filter((i) => i.pinned).length,
    }),
    [items],
  )
  const views = useMemo(() => {
    const set = new Set<ViewId>(items.map((i) => i.origin.view))
    if (filters.view !== 'all') set.add(filters.view)
    return Array.from(set).sort((a, b) => viewName(a).localeCompare(viewName(b)))
  }, [items, filters.view])
  const tickers = useMemo(() => {
    const set = new Set<string>(items.flatMap((i) => (i.origin.symbol ? [i.origin.symbol] : [])))
    if (filters.ticker !== 'all') set.add(filters.ticker)
    return Array.from(set).sort()
  }, [items, filters.ticker])
  const shown = useMemo(() => applyFilters(items, filters), [items, filters])

  const togglePin = useCallback((it: GalleryItem) => void setPinned(it.id, !it.pinned), [])
  const open = useCallback((id: string) => setOpenId(id), [])
  const close = useCallback(() => setOpenId(null), [])

  const current = openId ? items.find((i) => i.id === openId) : undefined
  useEffect(() => {
    if (openId && ready && !current) setOpenId(null)
  }, [openId, ready, current])
  const strip = current ? (shown.some((i) => i.id === current.id) ? shown : [current]) : []
  const at = current ? strip.findIndex((i) => i.id === current.id) : -1

  const step = (dir: -1 | 1) => {
    const next = strip[at + dir]
    if (next) setOpenId(next.id)
  }
  const del = async (it: GalleryItem) => {
    const neighbour = strip[at + 1] ?? strip[at - 1]
    await removeFromGallery(it.id)
    setOpenId(neighbour && neighbour.id !== it.id ? neighbour.id : null)
  }
  const clear = async () => {
    setClearing(false)
    const n = await clearUnpinned()
    setNote(n === 0 ? 'There was nothing to clear.' : `Removed ${plural(n, 'unsaved item', 'unsaved items')}. Saved items stay.`)
  }
  const unsaved = items.length - counts.saved

  return (
    <div className="gx-root" data-testid="gallery-view" ref={root}>
      <style>{GALLERY_CSS}</style>
      <Hero {...counts} />

      {ready && items.length === 0 ? (
        <section className="gx-empty" data-testid="gallery-empty" aria-labelledby="gx-empty-title">
          <Icon icon={Sparkles} size={30} />
          <h2 id="gx-empty-title">Your gallery is empty, for now</h2>
          <p>Run a simulation, a forecast or a backtest and every chart and prediction table will appear here on its own. Try one of these to get started.</p>
          <div className="gx-cta">
            <Button variant="primary" onClick={() => go('simulate')}>{VIEW_BY_ID.simulate.label}</Button>
            <Button onClick={() => go('forecast')}>{VIEW_BY_ID.forecast.label}</Button>
            <Button onClick={() => go('backtest')}>{VIEW_BY_ID.backtest.label}</Button>
          </div>
        </section>
      ) : (
        <>
          <section className="gx-bar" aria-label="Find items in your gallery">
            <div className="gx-row">
              <label className="gx-well">
                <Icon icon={Search} size={16} />
                <input
                  type="search"
                  value={filters.query}
                  onChange={(e) => patch({ query: e.target.value })}
                  placeholder="Search by title, view or run"
                  aria-label="Search the gallery"
                />
              </label>
              <select className="gx-select" aria-label="Sort order" value={filters.sort} onChange={(e) => patch({ sort: e.target.value === 'oldest' ? 'oldest' : 'newest' })}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
              <Button variant="ghost" icon={Trash} disabled={unsaved === 0} onClick={() => setClearing(true)}>Clear unsaved items</Button>
            </div>
            <div className="gx-row" role="group" aria-label="Show">
              <span className="gx-caption">Show</span>
              {KIND_CHIPS.map((k) => (
                <Chip key={k.id} selected={filters.kind === k.id} onClick={() => patch({ kind: k.id })}>{k.label}</Chip>
              ))}
            </div>
            {views.length > 0 && (
              <div className="gx-row" role="group" aria-label="View">
                <span className="gx-caption">View</span>
                <Chip selected={filters.view === 'all'} onClick={() => patch({ view: 'all' })}>Every view</Chip>
                {views.map((v) => (
                  <Chip key={v} selected={filters.view === v} onClick={() => patch({ view: filters.view === v ? 'all' : v })}>{viewName(v)}</Chip>
                ))}
              </div>
            )}
            {tickers.length > 0 && (
              <div className="gx-row" role="group" aria-label="Ticker">
                <span className="gx-caption">Ticker</span>
                <Chip selected={filters.ticker === 'all'} onClick={() => patch({ ticker: 'all' })}>Every ticker</Chip>
                {tickers.map((t) => (
                  <Chip key={t} mono selected={filters.ticker === t} onClick={() => patch({ ticker: filters.ticker === t ? 'all' : t })}>{t}</Chip>
                ))}
              </div>
            )}
          </section>

          <p className="gx-sr" role="status" aria-live="polite">{note}</p>
          {note && <p className="mt-3 text-sm text-muted" data-testid="gallery-note">{note}</p>}

          {!ready ? (
            <div className="gx-masonry" aria-busy="true" aria-label="Loading your gallery">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="gx-skel" />)}
            </div>
          ) : shown.length === 0 ? (
            <section className="gx-empty" data-testid="gallery-no-match">
              <h2>Nothing matches yet</h2>
              <p>No item fits these filters. Try a different word, or show everything again.</p>
              <div className="gx-cta">
                {isFiltered(filters) && <Button variant="primary" onClick={() => setFilters({ ...DEFAULT_FILTERS, sort: filters.sort })}>Show everything</Button>}
              </div>
            </section>
          ) : (
            <div className="gx-masonry" data-testid="gallery-grid">
              {shown.map((it) => (
                <Tile key={it.id} item={it} onOpen={open} onTogglePin={togglePin} />
              ))}
            </div>
          )}
        </>
      )}

      {current && (
        <Lightbox
          item={current}
          position={at + 1}
          total={strip.length}
          onClose={close}
          onStep={step}
          onTogglePin={togglePin}
          onDelete={(it) => void del(it)}
          fallbackFocus={() => root.current?.querySelector<HTMLElement>('.gx-open') ?? root.current}
        />
      )}
      {clearing && (
        <Modal label="Clear unsaved items" small onClose={() => setClearing(false)} fallbackFocus={() => root.current}>
          <h2 className="m-0 text-xl font-semibold">Clear unsaved items?</h2>
          <p className="mt-2 text-sm text-muted">
            This removes {plural(unsaved, 'item', 'items')} that you have not saved. Saved items stay. It cannot be undone.
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setClearing(false)} data-autofocus="">Keep them</Button>
            <Button variant="danger" onClick={() => void clear()}>Clear them</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}
