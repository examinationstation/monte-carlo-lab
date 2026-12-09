import { ChevronDown, Download, Link2, Save } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { SimResult } from '../../api/client'
import { Button, Chip, Icon, POPOVER, FOCUS, SampleBadge, Switch, toast } from '../../components'
import { loadPlotly } from '../../charts'
import { engineName } from '../../lib/words'
import { fmtInt } from '../../lib/format'
import { compareOverlay, useScenarioStore } from '../../state/scenarios'
import { useSimStore } from '../../state/simStore'
import { encodeSimQuery, shareUrl } from '../../state/urlState'
import { buildCsv, downloadText, exportName } from './exportCsv'

/** Copies the share link of the current inputs; says what happened in a toast. */
export async function copyShareLink(): Promise<boolean> {
  const url = shareUrl()
  try {
    await navigator.clipboard.writeText(url)
    toast('Link copied')
    return true
  } catch {
    toast('Could not copy. Copy the address from the browser bar instead.', 'warning')
    return false
  }
}

/** The Plotly element of the fan card, or null while another view is shown. */
function fanElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="panel-fan"] .js-plotly-plot')
}

function ExportMenu({ result }: { result?: SimResult }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        root.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const item = `flex min-h-9 pointer-coarse:min-h-11 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-sm text-ink hover:bg-surface-2 ${FOCUS}`
  return (
    <div ref={root} data-testid="export-menu" className="relative">
      <Button size="sm" icon={Download} aria-label="Export" title="Export" aria-expanded={open} aria-controls="export-options" disabled={!result} onClick={() => setOpen(!open)}>
        <span className="max-[639px]:hidden">Export</span>
        <Icon icon={ChevronDown} size={14} className="text-muted max-[639px]:hidden" />
      </Button>
      {open && result && (
        <div id="export-options" role="group" aria-label="Export options" className={`${POPOVER} absolute right-0 z-30 mt-1 grid w-56 gap-0.5 p-1`}>
          <button
            type="button"
            className={item}
            onClick={() => {
              setOpen(false)
              if (downloadText(exportName(result, 'csv'), buildCsv(result))) toast('CSV saved')
              else toast('Saving files is not available here', 'warning')
            }}
          >
            Table as CSV
          </button>
          <button
            type="button"
            className={item}
            onClick={() => {
              setOpen(false)
              const el = fanElement()
              if (!el) {
                toast('Switch to Fan or Paths to save the chart as a picture', 'warning')
                return
              }
              void loadPlotly().then((P) => P.downloadImage(el, { format: 'png', filename: exportName(result, 'png').replace(/\.png$/, ''), width: 1400, height: 700 }))
            }}
          >
            Chart as PNG
          </button>
        </div>
      )}
    </div>
  )
}

/** Save scenarios, overlay one on the fan, copy the share link and export. */
export function CompareBar({ result }: { result?: SimResult }) {
  const items = useScenarioStore((s) => s.items)
  const compareId = useScenarioStore((s) => s.compareId)
  const persisted = useScenarioStore((s) => s.persisted)
  const save = useScenarioStore((s) => s.save)
  const remove = useScenarioStore((s) => s.remove)
  const setCompareId = useScenarioStore((s) => s.setCompareId)
  const compareOn = useSimStore((s) => s.compareOn)
  const setCompareOn = useSimStore((s) => s.setCompareOn)
  const chosen = items.find((i) => i.id === compareId) ?? null
  const blocked = compareOn && chosen && result ? compareOverlay(chosen, { S0: result.S0, symbol: result.data.symbol }) === null : false

  return (
    <div data-testid="compare-bar" className="grid min-w-0 gap-2">
      <div className="flex min-w-0 items-center gap-2 min-[640px]:flex-wrap">
        <Button
          size="sm"
          icon={Save}
          aria-label="Save scenario"
          title="Save scenario"
          disabled={!result}
          onClick={() => {
            if (!result) return
            const sc = save(result, encodeSimQuery(useSimStore.getState()))
            if (useScenarioStore.getState().compareId == null) setCompareId(sc.id)
            toast(`${sc.label} saved`)
          }}
        >
          <span className="max-[639px]:hidden">Save scenario</span>
        </Button>
        {items.length > 0 && (
          <ul className="flex items-center gap-1 max-[639px]:min-w-0 max-[639px]:overflow-x-auto min-[640px]:flex-wrap" aria-label="Saved scenarios">
            {items.map((it) => (
              <li key={it.id}>
                <Chip
                  selected={it.id === compareId}
                  onClick={() => setCompareId(it.id)}
                  onRemove={() => remove(it.id)}
                  removeLabel={`Remove ${it.label}`}
                  title={`${it.symbol}, ${engineName(it.engine)}, ${fmtInt(it.horizon)} days, ${fmtInt(it.nPaths)} paths`}
                >
                  {it.label}
                  {it.isSample && <SampleBadge />}
                </Chip>
              </li>
            ))}
          </ul>
        )}
        <Switch
          label="Compare"
          testId="compare-toggle"
          checked={compareOn && chosen != null}
          disabled={items.length === 0}
          onChange={(v) => {
            if (v && !chosen && items.length > 0) setCompareId(items[items.length - 1].id)
            setCompareOn(v)
          }}
        />
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <Button size="sm" icon={Link2} aria-label="Copy link" title="Copy link" data-testid="share-link" onClick={() => void copyShareLink()}>
            <span className="max-[639px]:hidden">Copy link</span>
          </Button>
          <ExportMenu result={result} />
        </span>
      </div>
      {blocked && chosen && result && (
        <p data-testid="compare-note" role="status" className="text-xs text-warning">
          {chosen.label} is for {chosen.symbol}, so it cannot be drawn on {result.data.symbol}.
        </p>
      )}
      {!persisted && (
        <p className="text-xs text-muted">Saved scenarios could not be stored in this browser. They last until you leave the page.</p>
      )}
    </div>
  )
}
