import { ChevronDown, ChevronRight, RotateCcw, Settings2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { SimResult } from '../api/client'
import { Card, Field, Icon, IconButton } from '../components'
import { fmtPct, fmtSig } from '../lib/format'
import { minus } from '../lib/words'
import { useSimStore } from '../state/simStore'
import { groupParams, paramInfo, paramLabel } from './simulate/engineMeta'
import { useEngines } from './useEngines'

/** A number as the text of an `<input type="number">`: plain digits, point decimal, no grouping, 6 significant figures. */
const fmtNum = (v: number) => fmtSig(v, 6, { ascii: true })

/** Compact read only rendering for lists, matrices and other non scalar params. */
export function compact(v: unknown): string {
  const round = (x: unknown): unknown =>
    typeof x === 'number' ? Number(fmtSig(x, 4, { ascii: true })) : Array.isArray(x) ? x.map(round) : x
  const s = JSON.stringify(round(v)) ?? String(v)
  return s.length > 90 ? `${s.slice(0, 87)}…` : s
}

function ParamRow({ name, fitted, ppy, engine, exact = true }: { name: string; fitted: unknown; ppy: number; engine: string; exact?: boolean }) {
  const override = useSimStore((s) => s.overrides[name])
  const setOverride = useSimStore((s) => s.setOverride)
  const resetOverride = useSimStore((s) => s.resetOverride)
  const [draft, setDraft] = useState<string | null>(null)
  const isOverride = override !== undefined
  const note = paramInfo(name, engine)
  const label = paramLabel(name, engine)

  if (typeof fitted !== 'number') {
    return (
      <div className="grid min-w-0 content-start gap-2" data-testid={`param-${name}`}>
        <span className="flex items-center gap-1 text-xs font-medium text-muted">
          {label} (read only)
        </span>
        <code className="num break-all rounded-md border border-line bg-surface-2 px-2 py-2 font-mono text-xs">{minus(compact(fitted))}</code>
      </div>
    )
  }
  const current = override ?? fitted
  const helper =
    name === 'mu' ? `Daily, about ${fmtPct(current * ppy)} a year`
    : name === 'sigma' ? `Daily, about ${fmtPct(current * Math.sqrt(ppy))} a year`
    : 'In daily units'
  // The API echoes overridden values in result.params, so without a clean fit seen by the client the row is only "used in the last run".
  const hint = exact ? helper : `${helper}. Value used in the last run`
  return (
    <div data-testid={`param-${name}`} className="min-w-0">
      <Field label={`${label}${isOverride ? ' (override)' : ''}`} htmlFor={`param-${name}`} help={note?.help} hint={hint}>
        <div className="flex gap-2">
          <input
            id={`param-${name}`}
            type="number"
            step="any"
            value={draft ?? fmtNum(current)}
            className={`field num ${isOverride ? 'border-warning' : ''}`}
            onChange={(e) => {
              setDraft(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() === '' || !Number.isFinite(n)) return
              if (n === fitted) resetOverride(name)
              else setOverride(name, n)
            }}
            onBlur={() => setDraft(null)}
          />
          {isOverride && (
            <IconButton
              icon={RotateCcw}
              variant="secondary"
              label={`Reset ${label}`}
              tip={`Back to the ${exact ? 'fitted value' : 'value used in the last run'} ${minus(fmtNum(fitted))}`}
              onClick={() => {
                setDraft(null)
                resetOverride(name)
              }}
            />
          )}
        </div>
      </Field>
    </div>
  )
}

/** Collapsible fitted parameters editor. Edits become engine_params overrides on the next run. */
export function EngineParams({ result, bare = false, exclude = [] }: { result: SimResult | undefined; bare?: boolean; exclude?: string[] }) {
  const [openState, setOpen] = useState(false)
  // bare: lives inside another drawer (the Advanced drawer on Simulate), so it is always open and has no toggle of its own.
  const open = bare || openState
  const engine = useSimStore((s) => s.engine)
  const symbol = useSimStore((s) => s.symbol)
  const nOverrides = useSimStore((s) => Object.keys(s.overrides).length)
  const info = useEngines().find((e) => e.name === engine)

  // Only show params that belong to the current selection.
  const fresh = result && result.engine === engine && result.data.symbol.toUpperCase() === symbol.trim().toUpperCase()
  // result.params holds the OVERRIDDEN values after an override run, so the true fit is remembered from the last
  // run of the same engine and data made without overrides. The API does not return the unoverridden fit.
  const fits = useRef<Record<string, Record<string, unknown>>>({})
  const fitKey = fresh && result ? `${result.engine}|${JSON.stringify(result.request?.data ?? {})}` : null
  if (fresh && result && fitKey) {
    const used = (result.request as { engine_params?: Record<string, unknown> } | undefined)?.engine_params
    if (!used || Object.keys(used).length === 0) fits.current[fitKey] = result.params
  }
  const fit = fitKey ? fits.current[fitKey] : undefined
  const keys = (info?.param_keys ?? []).filter((k) => fresh && k in result.params && !exclude.includes(k))
  const groups = groupParams(keys, engine)

  const label = `Engine parameters${nOverrides > 0 ? ` (${nOverrides} override${nOverrides > 1 ? 's' : ''})` : ''}`
  const content =
    open &&
    (keys.length > 0 && result ? (
      <div className={`grid gap-4 ${bare ? 'mt-2' : 'mt-4'}`}>
        {groups.map((g) => (
          <div key={g.group} role="group" aria-label={g.group} className="grid min-w-0 gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-ink-2">
              <span>{g.group}</span>
              <span aria-hidden="true" className="h-px flex-1 bg-line" />
            </div>
            <div className="grid min-w-0 gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 168px), 1fr))' }}>
              {g.keys.map((k) => (
                <ParamRow key={`${result.run_id}-${k}`} name={k} fitted={fit && k in fit ? fit[k] : result.params[k]} exact={!!fit && k in fit} ppy={result.data.periods_per_year} engine={engine} />
              ))}
            </div>
          </div>
        ))}
      </div>
    ) : (
      <p className="mt-3 text-sm text-muted">Run this engine to see its parameters.</p>
    ))

  if (bare) {
    return (
      <section data-testid="engine-params" aria-label="Fitted parameters" className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-ink">
          <Icon icon={Settings2} size={16} className="text-muted" />
          <span title="Fitted from history. Edit to run what if cases.">{label}</span>
        </div>
        {content}
      </section>
    )
  }
  return (
    <Card as="section" testId="engine-params" ariaLabel="Fitted parameters">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-sm font-medium text-ink"
        aria-expanded={open}
        onClick={() => setOpen(!openState)}
      >
        <Icon icon={open ? ChevronDown : ChevronRight} size={16} className="text-muted" />
        <Icon icon={Settings2} size={16} className="text-muted" />
        <span title="Fitted from history. Edit to run what if cases.">{label}</span>
      </button>
      {content}
    </Card>
  )
}
