import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { api, type DataSource, type EngineName, type SymbolHit } from '../api/client'
import {
  COPULA_MAX_EXTRA, HORIZON_MAX, MAX_CELLS, MULTI_ASSET_ENGINE, N_PATHS_MAX, N_PATHS_MIN, useSimStore,
  type CopulaFamily,
} from '../state/simStore'
import { engineLabel, useEngines } from './useEngines'

const ENGINES: EngineName[] = [
  'gbm', 'merton', 'heston', 'garch', 'gjr_garch', 'egarch',
  'bootstrap_iid', 'bootstrap_block', 'fhs', 'hmm', 'copula', 'vg', 'nig',
]
const SOURCES: DataSource[] = ['auto', 'yfinance', 'twelvedata', 'ccxt', 'sample']

export const N_MIN = N_PATHS_MIN
export const N_MAX = N_PATHS_MAX
const SLIDER_STEPS = 1000

/** Log-scale slider position (0..1000) <-> n_paths (1,000..100,000). */
export const nToPos = (n: number) =>
  Math.round((Math.log10(Math.min(N_MAX, Math.max(N_MIN, n))) - 3) / 2 * SLIDER_STEPS)
export const posToN = (p: number) => {
  const raw = Math.pow(10, 3 + (p / SLIDER_STEPS) * 2)
  // 3 significant figures so the readout stays tidy
  const mag = Math.pow(10, Math.floor(Math.log10(raw)) - 2)
  return Math.min(N_MAX, Math.max(N_MIN, Math.round(raw / mag) * mag))
}

const fieldStyle: CSSProperties = {
  background: 'transparent',
  color: 'var(--text)',
  border: '1px solid var(--panel-border)',
  borderRadius: 8,
  padding: '6px 10px',
  fontSize: 14,
  width: '100%',
  minWidth: 0,
}

function Field({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs" style={{ color: 'var(--text-dim)' }}>
        {label}
      </label>
      {children}
    </div>
  )
}

function parseOptNumber(v: string): number | null {
  if (v.trim() === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

interface SymbolInputProps {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  /** When set (chip input), picking a hit or pressing Enter on free text commits the symbol. */
  onCommit?: (v: string) => void
}

function SymbolInput({ id, label, value: symbol, onChange: setSymbol, onCommit }: SymbolInputProps) {
  const [hits, setHits] = useState<SymbolHit[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const justPicked = useRef(false)
  const listId = useId()

  useEffect(() => {
    if (justPicked.current) {
      justPicked.current = false
      return
    }
    const q = symbol.trim()
    if (q.length === 0) {
      setHits([])
      return
    }
    const ctl = new AbortController()
    const t = setTimeout(() => {
      api
        .symbols(q, ctl.signal)
        .then((r) => {
          setHits(Array.isArray(r) ? r.slice(0, 8) : [])
          setActive(-1)
        })
        .catch(() => setHits([])) // autocomplete is best-effort; free text is still allowed
    }, 250)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [symbol])

  const pick = (h: SymbolHit) => {
    if (onCommit) {
      onCommit(h.symbol)
      setSymbol('')
    } else {
      justPicked.current = true
      setSymbol(h.symbol)
    }
    setOpen(false)
    setHits([])
  }

  const showList = open && hits.length > 0
  return (
    <div className="relative">
      <Field label={label} htmlFor={id}>
        <input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          style={fieldStyle}
          value={symbol}
          onChange={(e) => {
            setSymbol(e.target.value.toUpperCase())
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && hits.length) {
              e.preventDefault()
              setOpen(true)
              setActive((a) => (a + 1) % hits.length)
            } else if (e.key === 'ArrowUp' && hits.length) {
              e.preventDefault()
              setActive((a) => (a <= 0 ? hits.length - 1 : a - 1))
            } else if (e.key === 'Enter' && showList && active >= 0) {
              e.preventDefault()
              pick(hits[active])
            } else if (e.key === 'Enter' && onCommit) {
              e.preventDefault()
              if (symbol.trim()) {
                onCommit(symbol)
                setSymbol('')
                setOpen(false)
              }
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
        />
      </Field>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="glass absolute z-20 mt-1 max-h-64 w-72 overflow-auto p-1"
          style={{ background: 'var(--bg)' }}
        >
          {hits.map((h, i) => (
            <li
              key={`${h.symbol}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-sm"
              style={{ background: i === active ? 'var(--panel)' : undefined }}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(h)
              }}
            >
              <span className="min-w-0 truncate">
                <strong>{h.symbol}</strong>
                {h.name ? <span style={{ color: 'var(--text-dim)' }}> {h.name}</span> : null}
              </span>
              {h.asset_class ? (
                <span
                  className="shrink-0 rounded px-1.5 text-xs"
                  style={{ border: '1px solid var(--panel-border)', color: 'var(--accent)' }}
                >
                  {h.asset_class}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CommandBar({ onRun, running }: { onRun: () => void; running: boolean }) {
  const s = useSimStore()
  const tooBig = s.n_paths * s.horizon > MAX_CELLS
  const engines = useEngines()
  const info = engines.find((e) => e.name === s.engine)
  const multi = s.engine === MULTI_ASSET_ENGINE || !!info?.multi_asset
  const needsSymbols = multi && s.copulaSymbols.length < 1
  const canRun = !running && !tooBig && !needsSymbols
  const [draft, setDraft] = useState('')
  // Without a catalogue (loading / backend down) only gbm is offered.
  const options: { name: string; available: boolean; description?: string }[] =
    engines.length > 0 ? engines : ENGINES.map((name) => ({ name, available: name === 'gbm' }))
  const antiOk = info ? info.supports_antithetic : true
  const qmcOk = info ? info.supports_qmc : true

  // Ctrl+Enter runs from anywhere, but never while pending or over the size limit.
  const runRef = useRef(onRun)
  runRef.current = onRun
  const canRunRef = useRef(canRun)
  canRunRef.current = canRun
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        if (canRunRef.current) runRef.current()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  return (
    <form
      className="glass grid gap-3 p-4"
      style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}
      aria-label="Simulation settings"
      onSubmit={(e) => {
        e.preventDefault()
        if (canRun) onRun()
      }}
    >
      <SymbolInput id="cb-symbol" label="Symbol" value={s.symbol} onChange={s.setSymbol} />

      <Field label="Start" htmlFor="cb-start">
        <input id="cb-start" type="date" style={fieldStyle} value={s.start ?? ''} onChange={(e) => s.setStart(e.target.value || null)} />
      </Field>
      <Field label="End" htmlFor="cb-end">
        <input id="cb-end" type="date" style={fieldStyle} value={s.end ?? ''} onChange={(e) => s.setEnd(e.target.value || null)} />
      </Field>

      <Field label="Source" htmlFor="cb-source">
        <select id="cb-source" style={fieldStyle} value={s.source} onChange={(e) => s.setSource(e.target.value as DataSource)}>
          {SOURCES.map((x) => (
            <option key={x} value={x} style={{ background: 'var(--bg)' }}>{x}</option>
          ))}
        </select>
      </Field>

      <Field label="Engine" htmlFor="cb-engine">
        <select
          id="cb-engine"
          style={fieldStyle}
          value={s.engine}
          title={info?.description}
          onChange={(e) => s.setEngine(e.target.value as EngineName)}
        >
          {options.map((x) => (
            <option key={x.name} value={x.name} disabled={!x.available} title={x.description} style={{ background: 'var(--bg)' }}>
              {engineLabel(x.name)}
              {x.available ? '' : ' (unavailable)'}
            </option>
          ))}
        </select>
      </Field>

      <Field label={`Paths: ${s.n_paths.toLocaleString('en-US')}`} htmlFor="cb-npaths">
        <input
          id="cb-npaths"
          type="range"
          min={0}
          max={SLIDER_STEPS}
          step={1}
          value={nToPos(s.n_paths)}
          aria-label="Number of paths"
          aria-valuetext={`${s.n_paths} paths`}
          style={{ accentColor: 'var(--accent)' }}
          onChange={(e) => s.setNPaths(posToN(Number(e.target.value)))}
        />
      </Field>

      <Field label="Horizon (days)" htmlFor="cb-horizon">
        <input
          id="cb-horizon"
          type="number"
          min={1}
          max={HORIZON_MAX}
          style={fieldStyle}
          value={s.horizon}
          onChange={(e) => {
            const n = Math.floor(Number(e.target.value))
            if (Number.isFinite(n) && n > 0) s.setHorizon(n)
          }}
        />
      </Field>

      <Field label="Seed" htmlFor="cb-seed">
        <div className="flex gap-1">
          <input
            id="cb-seed"
            type="number"
            min={0}
            style={fieldStyle}
            value={s.seed}
            onChange={(e) => {
              const n = Math.floor(Number(e.target.value))
              if (Number.isFinite(n) && n >= 0) s.setSeed(n)
            }}
          />
          <button
            type="button"
            aria-label="Randomise seed"
            title="Randomise seed"
            className="cursor-pointer rounded-lg px-2"
            style={{ border: '1px solid var(--panel-border)', color: 'var(--accent)' }}
            onClick={() => s.setSeed(Math.floor(Math.random() * 1_000_000_000))}
          >
            🎲
          </button>
        </div>
      </Field>

      <Field label="Target price (optional)" htmlFor="cb-target">
        <input
          id="cb-target"
          type="number"
          min={0}
          step="any"
          style={fieldStyle}
          value={s.target ?? ''}
          onChange={(e) => s.setTarget(parseOptNumber(e.target.value))}
        />
      </Field>
      <Field label="Stop price (optional)" htmlFor="cb-stop">
        <input
          id="cb-stop"
          type="number"
          min={0}
          step="any"
          style={fieldStyle}
          value={s.stop ?? ''}
          onChange={(e) => s.setStop(parseOptNumber(e.target.value))}
        />
      </Field>

      <div className="flex items-end gap-4 text-sm">
        <label
          className="flex items-center gap-1.5"
          style={{ cursor: antiOk ? 'pointer' : 'not-allowed', opacity: antiOk ? 1 : 0.5 }}
          title={antiOk ? undefined : `${engineLabel(s.engine)} does not support antithetic variates`}
        >
          <input type="checkbox" disabled={!antiOk} checked={s.antithetic} onChange={(e) => s.setAntithetic(e.target.checked)} />
          Antithetic
        </label>
        <label
          className="flex items-center gap-1.5"
          style={{ cursor: qmcOk ? 'pointer' : 'not-allowed', opacity: qmcOk ? 1 : 0.5 }}
          title={qmcOk ? undefined : `${engineLabel(s.engine)} does not support quasi-Monte Carlo (Sobol)`}
        >
          <input type="checkbox" disabled={!qmcOk} checked={s.qmc} onChange={(e) => s.setQmc(e.target.checked)} />
          QMC
        </label>
      </div>

      {multi && (
        <div className="flex min-w-0 flex-col gap-1" style={{ gridColumn: '1 / -1' }} data-testid="copula-box">
          <div className="flex flex-wrap items-end gap-3">
            <div style={{ minWidth: 180 }}>
              <SymbolInput
                id="cb-copula"
                label={`Copula symbols (1–${COPULA_MAX_EXTRA} extra)`}
                value={draft}
                onChange={setDraft}
                onCommit={s.addCopulaSymbol}
              />
            </div>
            <Field label="Family" htmlFor="cb-family">
              <select
                id="cb-family"
                style={fieldStyle}
                value={s.copulaFamily}
                onChange={(e) => s.setCopulaFamily(e.target.value as CopulaFamily)}
              >
                <option value="gaussian" style={{ background: 'var(--bg)' }}>gaussian</option>
                <option value="student_t" style={{ background: 'var(--bg)' }}>student_t</option>
              </select>
            </Field>
            <ul className="flex flex-wrap gap-1.5" aria-label="Copula symbols">
              {s.copulaSymbols.map((c) => (
                <li
                  key={c}
                  className="flex items-center gap-1 rounded-full px-2 py-0.5 text-sm"
                  style={{ border: '1px solid var(--accent)', color: 'var(--accent)' }}
                >
                  {c}
                  <button type="button" aria-label={`Remove ${c}`} className="cursor-pointer" onClick={() => s.removeCopulaSymbol(c)}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {needsSymbols && (
            <p data-testid="copula-hint" className="text-xs" style={{ color: 'var(--c1)' }}>
              Add at least one extra symbol (press Enter) to run a multi-asset simulation.
            </p>
          )}
        </div>
      )}

      <div className="flex items-end">
        <button
          type="submit"
          disabled={!canRun}
          className="w-full cursor-pointer rounded-lg px-4 py-2 font-semibold disabled:cursor-wait disabled:opacity-60"
          style={{ background: 'var(--accent)', color: '#04121a' }}
        >
          {running ? 'Running…' : 'Run'}
        </button>
      </div>
      {tooBig && (
        <p role="alert" data-testid="size-hint" className="text-xs" style={{ color: 'var(--c1)', gridColumn: '1 / -1' }}>
          Paths × horizon = {(s.n_paths * s.horizon).toLocaleString('en-US')} exceeds the{' '}
          {MAX_CELLS.toLocaleString('en-US')} limit. Reduce paths or horizon.
        </p>
      )}
    </form>
  )
}
