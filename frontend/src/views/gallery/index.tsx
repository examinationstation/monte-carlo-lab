import { Search, Sparkles, Trash } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Dialog, EmptyState, Icon, IconButton, PageHeader, Segmented } from '../../components'
import { clearUnpinned, removeFromGallery, setPinned, useGalleryItems } from '../../gallery/store'
import type { GalleryItem } from '../../gallery/types'
import { fmtInt } from '../../lib/format'
import { VIEW_BY_ID, type ViewId } from '../meta'
import { applyFilters, DEFAULT_FILTERS, isFiltered, loadFilters, saveFilters, viewName, type GalleryFilters, type KindFilter } from './filters'
import { plural } from './format'
import { Lightbox } from './Lightbox'
import { GALLERY_CSS } from './styles'
import { Tile } from './Tile'

const KIND_OPTIONS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'chart', label: 'Charts' },
  { value: 'table', label: 'Prediction tables' },
  { value: 'saved', label: 'Saved' },
]

const go = (view: ViewId) => {
  window.location.hash = `#/${view}`
}

function Hero({ charts, tables, saved }: { charts: number; tables: number; saved: number }) {
  return (
    <div data-testid="gallery-hero">
      <PageHeader view="gallery" />
      <div className="gx-counts" aria-label="Gallery counts">
        <span className="gx-coin" data-testid="gallery-count-charts"><b>{fmtInt(charts)}</b><span>{charts === 1 ? 'chart' : 'charts'}</span></span>
        <span className="gx-coin" data-testid="gallery-count-tables"><b>{fmtInt(tables)}</b><span>{tables === 1 ? 'table' : 'tables'}</span></span>
        <span className="gx-coin" data-testid="gallery-count-saved"><b>{fmtInt(saved)}</b><span>saved</span></span>
      </div>
    </div>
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
        <div data-testid="gallery-empty">
          <EmptyState
            title="Your gallery is empty"
            hint="Run something and it appears here."
            icon={Sparkles}
            testId="gallery-empty-state"
            actions={[
              { label: VIEW_BY_ID.simulate.label, onClick: () => go('simulate') },
              { label: VIEW_BY_ID.forecast.label, onClick: () => go('forecast'), variant: 'secondary' },
              { label: VIEW_BY_ID.backtest.label, onClick: () => go('backtest'), variant: 'secondary' },
            ]}
          />
        </div>
      ) : (
        <>
          <section className="card grid gap-3" aria-label="Find items">
            <div className="gx-row">
              <label className="gx-well">
                <Icon icon={Search} size={16} />
                <input
                  type="search"
                  className="field"
                  value={filters.query}
                  onChange={(e) => patch({ query: e.target.value })}
                  placeholder="Search"
                  aria-label="Search the gallery"
                />
              </label>
              <select className="field gx-select" aria-label="Sort order" value={filters.sort} onChange={(e) => patch({ sort: e.target.value === 'oldest' ? 'oldest' : 'newest' })}>
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
              </select>
              <IconButton variant="ghost" icon={Trash} label="Clear unsaved items" disabled={unsaved === 0} onClick={() => setClearing(true)} />
            </div>
            <div className="gx-row">
              <span className="gx-caption" aria-hidden="true">Show</span>
              <div className="gx-scroll">
                <Segmented<KindFilter> label="Show" options={KIND_OPTIONS} value={filters.kind} onChange={(kind) => patch({ kind })} />
              </div>
            </div>
            {views.length > 0 && (
              <div className="gx-row">
                <span className="gx-caption" aria-hidden="true">View</span>
                <div className="gx-scroll">
                  <Segmented<string>
                    label="View"
                    options={[{ value: 'all', label: 'Every view' }, ...views.map((v) => ({ value: v, label: viewName(v) }))]}
                    value={filters.view}
                    onChange={(v) => patch({ view: v as GalleryFilters['view'] })}
                  />
                </div>
              </div>
            )}
            {tickers.length > 0 && (
              <div className="gx-row">
                <span className="gx-caption" aria-hidden="true">Ticker</span>
                <div className="gx-scroll">
                  <Segmented<string>
                    label="Ticker"
                    options={[{ value: 'all', label: 'Every ticker' }, ...tickers.map((t) => ({ value: t, label: t }))]}
                    value={filters.ticker}
                    onChange={(t) => patch({ ticker: t })}
                  />
                </div>
              </div>
            )}
          </section>

          <p className="gx-sr" role="status" aria-live="polite">{note}</p>
          {note && <p className="m-0 text-sm text-muted" data-testid="gallery-note">{note}</p>}

          {!ready ? (
            <div className="gx-masonry" aria-busy="true" aria-label="Loading your gallery">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="gx-skel" />)}
            </div>
          ) : shown.length === 0 ? (
            <div data-testid="gallery-no-match">
              <EmptyState
                title="Nothing matches"
                testId="gallery-no-match-state"
                actions={isFiltered(filters) ? [{ label: 'Show everything', onClick: () => setFilters({ ...DEFAULT_FILTERS, sort: filters.sort }) }] : undefined}
              />
            </div>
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
        />
      )}
      {clearing &&
        createPortal(
          <Dialog label="Clear unsaved items" onClose={() => setClearing(false)} width="max-w-[480px]" initialFocus="[data-autofocus]">
            <div className="p-5">
              <h2 className="m-0 text-base font-semibold">Clear unsaved items?</h2>
              <p className="mb-0 mt-2 text-sm text-muted">
                This removes {plural(unsaved, 'item', 'items')} that you have not saved. Saved items stay. It cannot be undone.
              </p>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Button variant="ghost" onClick={() => setClearing(false)} data-autofocus="">Keep them</Button>
                <Button variant="danger" onClick={() => void clear()}>Clear them</Button>
              </div>
            </div>
          </Dialog>,
          document.body,
        )}
    </div>
  )
}
