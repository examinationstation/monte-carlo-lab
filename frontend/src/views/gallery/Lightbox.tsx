import { ArrowUpRight, ChevronLeft, ChevronRight, Download, Pin, PinOff, Trash, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Dialog, Icon, IconButton, Notice, SampleBadge } from '../../components'
import { asDraw, type PlotlyDraw } from '../../gallery/internal/plotlyDraw'
import { rethemeFigure } from '../../gallery/internal/retheme'
import type { GalleryItem } from '../../gallery/types'
import { viewName } from './filters'
import { cellText, downloadBlob, fileBaseName, longDate, tableToCsv, tidy } from './format'

type ChartItem = GalleryItem & { kind: 'chart' }
type TableItem = GalleryItem & { kind: 'table' }

interface LivePlot {
  el: HTMLElement
  P: PlotlyDraw
}

/** Draws the stored figure live. One plot at a time: it is purged when the item changes or the lightbox closes. */
function LiveFigure({ item, plotRef, onDrawn }: { item: ChartItem; plotRef: { current: LivePlot | null }; onDrawn: (ok: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    const el = ref.current
    let P: PlotlyDraw | null = null
    let purge: ((t: HTMLElement) => void) | null = null
    onDrawn(false)
    void (async () => {
      try {
        const mod = await import('../../charts/usePlotly')
        P = asDraw(await mod.loadPlotly())
        const drawApi = P as unknown as Parameters<typeof mod.safePurge>[0]
        purge = (t) => mod.safePurge(drawApi, t)
        if (!alive || !el) return
        const fig = JSON.parse(JSON.stringify(item.figure)) as { data: unknown[]; layout: Record<string, unknown> }
        const layout: Record<string, unknown> = { ...fig.layout, autosize: true }
        delete layout.width
        delete layout.height
        delete layout.uirevision
        const themed = rethemeFigure(fig.data, layout)
        await P.newPlot(el, themed.data, themed.layout, { ...mod.plotConfig({}), responsive: true })
        if (!alive) {
          purge?.(el)
          return
        }
        plotRef.current = { el, P }
        onDrawn(true)
      } catch {
        if (alive) setFailed(true)
      }
    })()
    return () => {
      alive = false
      plotRef.current = null
      if (P && el) {
        // Same safe purge as usePlotly.
        if (purge) purge(el)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id])
  return (
    <>
      <div ref={ref} className="gx-plot" data-testid="gallery-live-plot" />
      {failed && <p className="p-6 text-sm text-muted" role="alert">This chart could not be drawn right now. Try opening it again.</p>}
    </>
  )
}

function FullLedger({ item }: { item: TableItem }) {
  return (
    <div className="gx-ledger-wrap">
    <table className="gx-sheet" aria-label={tidy(item.title)} data-testid="gallery-ledger">
      <thead>
        <tr>
          {item.columns.map((c) => (
            <th key={c.key} scope="col" className={c.align === 'right' ? 'gx-r' : undefined}>{tidy(c.label)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {item.rows.map((r, i) => (
          <tr key={i}>
            {item.columns.map((c) => (
              <td key={c.key} className={c.align === 'right' ? 'gx-r' : undefined}>{cellText(r[c.key])}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  )
}

export function Lightbox({
  item, position, total, onClose, onStep, onTogglePin, onDelete,
}: {
  item: GalleryItem
  /** 1 based position in the filtered list. */
  position: number
  total: number
  onClose: () => void
  onStep: (dir: -1 | 1) => void
  onTogglePin: (item: GalleryItem) => void
  onDelete: (item: GalleryItem) => void
}) {
  const titleId = useId()
  const plotRef = useRef<LivePlot | null>(null)
  const [drawn, setDrawn] = useState(false)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => setConfirming(false), [item.id])

  const title = tidy(item.title)
  const canPrev = position > 1
  const canNext = position < total

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined)
  keyRef.current = (e) => {
    if (e.key === 'Escape' && confirming) {
      e.preventDefault()
      e.stopPropagation()
      setConfirming(false)
      return
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return
      e.preventDefault()
      if (e.key === 'ArrowLeft' && canPrev) onStep(-1)
      if (e.key === 'ArrowRight' && canNext) onStep(1)
    }
  }
  // Capture phase on window: runs before the dialog's own Escape handler, so Escape can cancel the delete question first.
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [])

  const downloadImage = async () => {
    const live = plotRef.current
    if (!live) return
    try {
      await live.P.downloadImage(live.el, { format: 'png', filename: fileBaseName(item), width: Math.max(800, live.el.clientWidth), height: Math.max(500, live.el.clientHeight) })
    } catch {
      /* the browser refused the download: nothing else to do */
    }
  }
  const downloadCsv = () => {
    if (item.kind !== 'table') return
    downloadBlob(new Blob([tableToCsv(item)], { type: 'text/csv;charset=utf-8' }), `${fileBaseName(item)}.csv`)
  }
  const openView = () => {
    window.location.hash = `#/${item.origin.view}`
    onClose()
  }

  return createPortal(
    <Dialog label={title} onClose={onClose} width="max-w-[1180px]" initialFocus="[data-autofocus]">
      <div className="gx-head">
        <div className="min-w-0 flex-1">
          <h2 id={titleId}>{title}</h2>
          <div className="gx-meta">
            <span>{viewName(item.origin.view)}</span>
            {item.origin.symbol && <span className="gx-tk">{item.origin.symbol}</span>}
            <span>{longDate(item.createdAt)}</span>
            {item.origin.runLabel && <span>{tidy(item.origin.runLabel)}</span>}
            {item.pinned && <span className="gx-saved"><Icon icon={Pin} size={12} />Saved</span>}
            {item.isSample && <SampleBadge />}
            <span aria-live="polite">{position} of {total}</span>
          </div>
          {item.subtitle && <p className="mt-2 text-sm text-muted">{tidy(item.subtitle)}</p>}
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} data-autofocus="" />
      </div>
      <div className="gx-stage" data-testid="gallery-stage">
        <IconButton icon={ChevronLeft} label="Previous item" className="gx-step gx-prev" disabled={!canPrev} onClick={() => onStep(-1)} variant="secondary" />
        <IconButton icon={ChevronRight} label="Next item" className="gx-step gx-next" disabled={!canNext} onClick={() => onStep(1)} variant="secondary" />
        {item.kind === 'chart' && item.is3d ? (
          <div className="p-6" data-testid="gallery-old-format">
            <Notice tone="warning" role="alert">
              <p className="m-0">This chart was saved in an old 3D format and can no longer be drawn.</p>
              <div className="mt-2">
                <Button icon={Trash} variant="danger" size="sm" onClick={() => onDelete(item)}>Delete this item</Button>
              </div>
            </Notice>
          </div>
        ) : item.kind === 'chart' ? <LiveFigure key={item.id} item={item} plotRef={plotRef} onDrawn={setDrawn} /> : <FullLedger item={item} />}
      </div>
      {item.kind === 'table' && item.note && <p className="mx-6 mt-3 text-sm text-muted">{tidy(item.note)}</p>}
      <div className="gx-actions">
        {item.kind === 'chart' ? (
          <Button icon={Download} variant="primary" onClick={() => void downloadImage()} disabled={!drawn || !!item.is3d}>Download image</Button>
        ) : (
          <Button icon={Download} variant="primary" onClick={downloadCsv}>Download table</Button>
        )}
        <Button icon={item.pinned ? PinOff : Pin} onClick={() => onTogglePin(item)}>{item.pinned ? 'Unsave' : 'Save'}</Button>
        <Button icon={ArrowUpRight} onClick={openView}>Open the view</Button>
        <span className="gx-spacer" />
        {confirming ? (
          <span className="gx-confirm" role="alertdialog" aria-label="Confirm delete">
            <span>Delete this item for good?</span>
            <Button variant="danger" size="sm" onClick={() => onDelete(item)}>Yes, delete it</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>Keep it</Button>
          </span>
        ) : (
          <Button icon={Trash} variant="ghost" onClick={() => setConfirming(true)}>Delete</Button>
        )}
      </div>
    </Dialog>,
    document.body,
  )
}
