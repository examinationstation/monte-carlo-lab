import { ChevronDown, Dices, Play, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { api, type DataSource, type EngineName, type SimResult, type SymbolHit } from '../../api/client'
import { Advanced, Badge, Button, Chip, Field, Icon, InfoTip, SliderField, Switch, POPOVER, FOCUS } from '../../components'
import { annualDrift, annualVol, dailyDrift, dailyVol, fmtInt, fmtNumber, fmtPrice } from '../../lib/format'
import { copulaFamilyName, fmtDate, plainWords, sourceName } from '../../lib/words'
import { SNAPSHOT } from '../../snapshot/replay'
import {
  COPULA_MAX_EXTRA, HORIZON_MAX, MAX_CELLS, MULTI_ASSET_ENGINE, N_PATHS_MAX, N_PATHS_MIN, useSimStore, type CopulaFamily,
} from '../../state/simStore'
import { engineLabel, useEngines } from '../useEngines'
import { engineMeta } from './engineMeta'
import { HORIZON_MARKS, hasAdvancedInputs, isFitted, nToPos, posToN, round1 } from './params'
import { pathsMessage, setPathsInvalid } from './pathsGuard'
import { PresetRow } from './PresetRow'
import { mayLiveRun } from './useAutoUpdate'
import { useFittedParams } from './useFit'

const ENGINES: EngineName[] = [
  'gbm', 'merton', 'heston', 'garch', 'gjr_garch', 'egarch',
  'bootstrap_iid', 'bootstrap_block', 'fhs', 'hmm', 'copula', 'vg', 'nig',
]
const SOURCES: DataSource[] = ['auto', 'yfinance', 'twelvedata', 'ccxt', 'sample']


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
  help?: string
  error?: string | null
}

/** Free-text ticker box with best-effort /symbols autocomplete. The typed text is the value (no Enter needed). */
function SymbolInput({ id, label, value: symbol, onChange: setSymbol, onCommit, help, error }: SymbolInputProps) {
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
    if (q.length === 0) return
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
      // Only armed when the text really changes: an equal value is a no-op and the effect that clears it never runs.
      justPicked.current = h.symbol !== symbol
      setSymbol(h.symbol)
    }
    setOpen(false)
    setHits([])
  }

  // An empty box shows no suggestions (the list is only refreshed for non empty text).
  const showList = open && symbol.trim().length > 0 && hits.length > 0
  return (
    <div className="relative min-w-0">
      <Field label={label} help={help} htmlFor={id} error={error}>
        <div className="relative">
          <Icon icon={Search} size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="field num pl-9 font-medium uppercase"
            value={symbol}
            onChange={(e) => {
              justPicked.current = false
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
        </div>
      </Field>
      {showList && (
        <ul id={listId} role="listbox" aria-label="Suggestions" className={`${POPOVER} absolute z-30 mt-1 max-h-64 w-72 max-w-[calc(100vw-2rem)] overflow-auto p-1`}>
          {hits.map((h, i) => (
            <li
              key={`${h.symbol}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 text-sm hover:bg-surface-2 ${i === active ? 'bg-surface-2' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(h)
              }}
            >
              <span className="min-w-0 truncate">
                <strong className="font-mono font-medium">{h.symbol}</strong>
                {h.name ? <span className="text-muted"> {h.name}</span> : null}
              </span>
              {h.asset_class ? <Badge tone="accent">{h.asset_class}</Badge> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A checkbox whose <label> carries the reason it is disabled as a title (tests and screen readers rely on it). */
function Toggle({ label, help, checked, disabled, title, onChange }: { label: string; help: string; checked: boolean; disabled: boolean; title?: string; onChange: (v: boolean) => void }) {
  return (
    <div className={`flex items-center gap-2 ${disabled ? 'opacity-45' : ''}`}>
      <label className={`flex items-center gap-2 text-sm ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`} title={title}>
        <input type="checkbox" className={`size-4 cursor-pointer accent-accent disabled:cursor-not-allowed ${FOCUS}`} disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      <InfoTip text={help} />
    </div>
  )
}

/** An optional price level (target or stop). Commits on blur, and only when the text really changed. */
function PriceField({ id, label, help, value, onChange, onCommit }: { id: string; label: string; help: string; value: number | null; onChange: (v: number | null) => void; onCommit: () => void }) {
  const start = useRef<number | null | undefined>(undefined)
  return (
    <Field label={label} htmlFor={id} help={help}>
      <input
        id={id}
        type="number"
        min={0}
        step="any"
        className="field num"
        value={value ?? ''}
        onFocus={() => {
          start.current = value
        }}
        onChange={(e) => onChange(parseOptNumber(e.target.value))}
        onBlur={() => {
          if (start.current !== undefined && start.current !== value) onCommit()
          start.current = undefined
        }}
      />
    </Field>
  )
}

/** One heading of the inputs panel (design-system 7: 12 px, medium, text-2). */
function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mb-3 text-xs font-medium text-ink-2">{children}</h3>
}

export interface SimFormProps {
  onRun: () => void
  running: boolean
  /** The last result (its S0 and fitted parameters feed the read only start price and the drift and volatility sliders). */
  result?: SimResult
  /** Called after a committed change that a debounced re run should pick up (never while typing or dragging). */
  onCommit?: () => void
  /** Inputs changed since the last run and no automatic run is coming: shows the "run to update" chip. */
  stale?: boolean
  /** Extra fields for the Advanced disclosure (the engine parameters). */
  extra?: ReactNode
  /** Called on every change of a slider drag; true when the live path is active (the live value is then written to the store). */
  onLive?: () => boolean
  /** Changes when something outside the form (the address) set inputs: the Advanced block opens if one of its fields is no longer the default. */
  advancedSignal?: number
}

/** The simulator's inputs panel (design-system 8.1). Element ids (`cb-*`) are stable for tests and e2e. */
export function SimForm({ onRun, running, result, onCommit, stale = false, extra, onLive, advancedSignal = 0 }: SimFormProps) {
  const s = useSimStore()
  const engines = useEngines()
  const info = engines.find((e) => e.name === s.engine)
  const multi = s.engine === MULTI_ASSET_ENGINE || !!info?.multi_asset
  // The API multiplies by the number of assets for multi asset engines.
  const cells = s.n_paths * s.horizon * (multi ? 1 + s.copulaSymbols.length : 1)
  const tooBig = cells > MAX_CELLS
  const dupSymbol = multi && s.copulaSymbols.includes(s.symbol.trim().toUpperCase())
  const needsSymbols = multi && s.copulaSymbols.length < 1
  // The paths box: a typed number outside 1,000 to 100,000 shows a message and blocks every run until it is fixed.
  const [pathsNote, setPathsNote] = useState<{ text: string; blocking: boolean } | null>(null)
  const pathsBlocking = pathsNote?.blocking === true
  useEffect(() => {
    setPathsInvalid(pathsBlocking)
    return () => setPathsInvalid(false)
  }, [pathsBlocking])
  const canRun = !running && !tooBig && !needsSymbols && !dupSymbol && !pathsBlocking
  const [draft, setDraft] = useState('')
  // Without a catalogue (loading / backend down) only gbm is offered.
  const options: { name: string; available: boolean; description?: string }[] =
    engines.length > 0 ? engines : ENGINES.map((name) => ({ name, available: name === 'gbm' }))
  const antiOk = info ? info.supports_antithetic : true
  const qmcOk = info ? info.supports_qmc : true
  const meta = engineMeta(s.engine)
  const engineTip = `${engineLabel(s.engine)}: ${meta.plain || plainWords(info?.description)}${info ? ` Antithetic draws: ${antiOk ? 'supported' : 'not supported'}. Quasi Monte Carlo: ${qmcOk ? 'supported' : 'not supported'}.` : ''}`
  const commit = () => onCommit?.()

  // Live updates only follow a pointer drag of a slider (typing in a number field or a key step uses the commit path).
  const dragging = useRef(false)
  useEffect(() => {
    const up = () => {
      dragging.current = false
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [])

  // Advanced block: open from the start when one of its inputs is not the default, and again when a preset or the address sets one.
  const [initialAdvanced] = useState(() => hasAdvancedInputs(useSimStore.getState()))
  const [advKey, setAdvKey] = useState(0)
  const [seenSignal, setSeenSignal] = useState(advancedSignal)
  const openAdvanced = () => {
    if (hasAdvancedInputs(useSimStore.getState())) setAdvKey((k) => k + 1)
  }
  if (seenSignal !== advancedSignal) {
    setSeenSignal(advancedSignal)
    openAdvanced()
  }
  const advOpen = initialAdvanced || advKey > 0

  // ----- drift and volatility (annual percent on screen, DAILY values in the request) -----
  const { fit, exact, ppy } = useFittedParams(result)
  const fittedMu = typeof fit?.mu === 'number' ? fit.mu : null
  const fittedSigma = typeof fit?.sigma === 'number' ? fit.sigma : null
  const hasMu = !!info?.param_keys?.includes('mu')
  const hasSigma = !!info?.param_keys?.includes('sigma')
  const [live, setLive] = useState<{ mu?: number; sigma?: number }>({})
  const driftPct = (daily: number) => annualDrift(daily, ppy) * 100
  const volPct = (daily: number) => annualVol(daily, ppy) * 100
  const muNow = s.overrides.mu ?? fittedMu
  const sigmaNow = s.overrides.sigma ?? fittedSigma
  const driftShown = live.mu ?? (muNow == null ? null : round1(driftPct(muNow)))
  const volShown = live.sigma ?? (sigmaNow == null ? null : round1(volPct(sigmaNow)))
  const driftBounds = { min: Math.min(-100, Math.floor((driftShown ?? 0) - 50)), max: Math.max(200, Math.ceil((driftShown ?? 0) + 50)) }
  const volBounds = { min: 0, max: Math.max(300, Math.ceil((volShown ?? 0) * 1.5)) }
  // Writes the value as an override (or clears it when it is the fitted value). Returns true when the store changed.
  const writeParam = (key: 'mu' | 'sigma', pct: number): boolean => {
    const fitted = key === 'mu' ? fittedMu : fittedSigma
    if (fitted == null) return false
    const daily = key === 'mu' ? dailyDrift(pct / 100, ppy) : dailyVol(pct / 100, ppy)
    const back = isFitted(daily, fitted, key === 'mu' ? driftPct : volPct)
    const cur = useSimStore.getState().overrides[key]
    if (back) {
      if (cur === undefined) return false
      s.resetOverride(key)
    } else {
      if (cur === daily) return false
      s.setOverride(key, daily)
    }
    return true
  }
  const commitParam = (key: 'mu' | 'sigma', pct: number) => {
    setLive((l) => ({ ...l, [key]: undefined }))
    if (writeParam(key, pct)) commit()
  }
  // During a drag the value goes through the same write as a commit, but only while live updates are allowed (small runs).
  const liveParam = (key: 'mu' | 'sigma', pct: number) => {
    setLive((l) => ({ ...l, [key]: pct }))
    if (dragging.current && onLive && mayLiveRun() && onLive()) writeParam(key, pct)
  }
  // A drag that ends where it began commits nothing; releasing the pointer drops the unfinished value. Typing is not
  // dropped on key up or blur, so the slider follows the field while the value is typed.
  const dropLive = () => setLive({})
  const needsFit = (hasMu || hasSigma) && fit == null
  const params = (hasMu || hasSigma) && (
    <div className="grid gap-4" onPointerUp={dropLive}>
      {hasMu && (
        <SliderField
          label="Drift"
          testId="slider-drift"
          unit="%"
          value={driftShown}
          min={driftBounds.min}
          max={driftBounds.max}
          step={0.5}
          disabled={fittedMu == null}
          format={(v) => `${fmtNumber(v, { dp: 1 })} percent a year`}
          help={`Average yearly growth of the price. ${exact ? 'Fitted from history.' : 'Value used in the last run.'} Change it to ask what if.`}
          onChange={(v) => liveParam('mu', v)}
          onCommit={(v) => commitParam('mu', v)}
        />
      )}
      {hasSigma && (
        <SliderField
          label="Volatility"
          testId="slider-vol"
          unit="%"
          value={volShown}
          min={volBounds.min}
          max={volBounds.max}
          step={0.5}
          disabled={fittedSigma == null}
          format={(v) => `${fmtNumber(v, { dp: 1 })} percent a year`}
          help={`Typical size of the yearly swings of the price. ${exact ? 'Fitted from history.' : 'Value used in the last run.'}`}
          onChange={(v) => liveParam('sigma', v)}
          onCommit={(v) => commitParam('sigma', v)}
        />
      )}
      {needsFit && <p className="text-xs text-muted">Run once to fit the model</p>}
      {(s.overrides.mu !== undefined || s.overrides.sigma !== undefined) && (
        <Button
          size="sm"
          variant="ghost"
          className="w-fit"
          onClick={() => {
            s.resetOverride('mu')
            s.resetOverride('sigma')
            commit()
          }}
        >
          Reset to fitted
        </Button>
      )}
    </div>
  )

  // ----- seed -----
  const seedStart = useRef<number | null>(null)

  const s0 = result?.S0
  const lastClose = result?.data.last

  return (
    <aside aria-label="Simulation inputs" data-testid="sim-inputs" className="card min-w-0 lg:sticky lg:top-20 lg:self-start">
      <form
        aria-label="Simulation settings"
        className="grid divide-y divide-line [&>*]:py-4 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0"
        onPointerDown={(e) => {
          dragging.current = (e.target as HTMLInputElement).type === 'range'
        }}
        onSubmit={(e) => {
          e.preventDefault()
          if (canRun) onRun()
        }}
      >
        <section aria-label="Asset" className="min-w-0">
          <Heading>Asset</Heading>
          <div className="grid gap-3">
            <SymbolInput id="cb-symbol" label="Symbol" value={s.symbol} onChange={s.setSymbol} help="Ticker of the asset, for example SPY, Apple or Bitcoin." error={dupSymbol ? 'This symbol is also in the extra symbols list. Remove it there or pick another one.' : null} />
            <div data-testid="s0-readout" className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-medium text-ink-2">Start price</span>
              <span className="num text-sm text-ink">
                {s0 != null ? fmtPrice(s0) : <span className="text-muted">Fetched on run</span>}
                {s0 != null && lastClose ? <span className="ml-2 text-xs text-muted">last close {fmtDate(lastClose)}</span> : null}
              </span>
            </div>
          </div>
        </section>

        <section aria-label="Outlook" className="min-w-0">
          <Heading>Outlook</Heading>
          <PresetRow
            paramKeys={info?.param_keys}
            fit={fit}
            onApplied={() => {
              openAdvanced()
              commit()
            }}
          />
          {params && <div className="mt-4">{params}</div>}
        </section>

        <section aria-label="Scenario" className="min-w-0">
          <Heading>Time and paths</Heading>
          <div className="grid gap-4">
            <SliderField
              label="Horizon"
              id="cb-horizon"
              testId="slider-horizon"
              unit="days"
              value={s.horizon}
              min={1}
              max={HORIZON_MAX}
              step={1}
              sliderMin={21}
              sliderMax={HORIZON_MAX}
              marks={HORIZON_MARKS}
              format={(v) => `${fmtInt(v)} trading days`}
              help={`How many trading days ahead to simulate (1 to ${fmtInt(HORIZON_MAX)}). About 252 trading days make a year.`}
              onChange={(v) => {
                s.setHorizon(v)
                if (dragging.current) onLive?.()
              }}
              onCommit={commit}
            />
            <div
              onChangeCapture={(e) => {
                const t = e.target as HTMLInputElement
                if (t.type !== 'number') return
                const msg = pathsMessage(t.value, N_PATHS_MIN, N_PATHS_MAX)
                setPathsNote(msg ? { text: msg, blocking: true } : null)
              }}
              onKeyDownCapture={(e) => {
                if (e.key !== 'Enter' || (e.target as HTMLInputElement).type !== 'number') return
                // Enter applies the nearest allowed value; the message stays until the next edit, so the change is not silent.
                setPathsNote((n) => (n ? { text: `${n.text.replace(/\.$/, '')}, so the nearest allowed value was used.`, blocking: false } : n))
              }}
              onBlurCapture={(e) => {
                if ((e.target as HTMLInputElement).type !== 'number') return
                setPathsNote((n) => (n && n.blocking ? { text: `${n.text.replace(/\.$/, '')}, so the nearest allowed value was used.`, blocking: false } : n))
              }}
            >
            <SliderField
              error={pathsNote?.text}
              label="Number of paths"
              id="cb-npaths"
              testId="slider-paths"
              value={s.n_paths}
              min={N_PATHS_MIN}
              max={N_PATHS_MAX}
              step={1000}
              toPosition={nToPos}
              fromPosition={posToN}
              format={(v) => `${fmtInt(v)} paths`}
              help="How many random price paths to simulate (1,000 to 100,000)."
              onChange={(v) => {
                s.setNPaths(v)
                if (dragging.current) onLive?.()
              }}
              onCommit={commit}
            />
            </div>
          </div>
        </section>

        <section aria-label="Run" className="grid min-w-0 gap-3">
          {!SNAPSHOT && <Switch label="Auto update" testId="auto-update" checked={s.autoUpdate} onChange={s.setAutoUpdate} />}
          <Button type="submit" variant="primary" size="lg" icon={Play} loading={running} disabled={!canRun} aria-label={running ? 'Running' : 'Run'} className="w-full">
            {running ? 'Running' : 'Run simulation'}
          </Button>
          {stale && !running && (
            <p data-testid="stale-chip" role="status" className="w-fit rounded-sm bg-warning-soft px-2 py-1 text-xs font-medium text-warning">
              Inputs changed, run to update
            </p>
          )}
          {tooBig && (
            <p role="alert" data-testid="size-hint" className="text-xs text-warning">
              Paths times horizon{multi ? ' times assets' : ''} is {fmtInt(cells)}, which is over the limit of {fmtInt(MAX_CELLS)}. Reduce the paths or the horizon.
            </p>
          )}
          <p className="text-xs text-muted">Press Ctrl and Enter to run from anywhere.</p>
        </section>

        <Advanced key={advKey} title="Advanced" hint="Model, seed, dates, source" persistKey={advOpen ? undefined : 'simulate-form'} defaultOpen={advOpen}>
          <div className="grid min-w-0 gap-4">
        <section aria-label="Model" className="min-w-0">
          <Heading>Model</Heading>
          <div className="grid gap-4">
            <Field label="Engine" htmlFor="cb-engine" help={engineTip}>
              <span className="relative block min-w-0">
                <select
                  id="cb-engine"
                  className="field w-full appearance-none pr-8"
                  value={s.engine}
                  title={info?.description ? plainWords(info.description) : undefined}
                  onChange={(e) => {
                    s.setEngine(e.target.value as EngineName)
                    commit()
                  }}
                >
                  {options.map((x) => (
                    <option key={x.name} value={x.name} disabled={!x.available} title={x.description ? plainWords(x.description) : undefined}>
                      {engineLabel(x.name)}
                      {x.available ? '' : ' (unavailable)'}
                    </option>
                  ))}
                </select>
                <Icon icon={ChevronDown} size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
              </span>
            </Field>
            {multi && (
              <div className="grid min-w-0 gap-2" data-testid="copula-box">
                <SymbolInput
                  id="cb-copula"
                  label={`Copula symbols (1 to ${COPULA_MAX_EXTRA} extra)`}
                  help="Other assets to simulate together with the main one, so their joint moves are kept. Type a ticker and press Enter."
                  value={draft}
                  onChange={setDraft}
                  onCommit={s.addCopulaSymbol}
                />
                <Field label="Family" htmlFor="cb-family" help="Gaussian: joint moves are normal. Student T: assets crash together more often.">
                  <span className="relative block min-w-0">
                    <select id="cb-family" className="field w-full appearance-none pr-8" value={s.copulaFamily} onChange={(e) => s.setCopulaFamily(e.target.value as CopulaFamily)}>
                      <option value="gaussian">{copulaFamilyName('gaussian')}</option>
                      <option value="student_t">{copulaFamilyName('student_t')}</option>
                    </select>
                    <Icon icon={ChevronDown} size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
                  </span>
                </Field>
                <ul className="flex flex-wrap gap-1" aria-label="Copula symbols">
                  {s.copulaSymbols.map((c) => (
                    <li key={c}>
                      <Chip mono selected onRemove={() => s.removeCopulaSymbol(c)} removeLabel={`Remove ${c}`}>
                        {c}
                      </Chip>
                    </li>
                  ))}
                </ul>
                {needsSymbols && (
                  <p data-testid="copula-hint" className="text-xs text-warning">
                    Add at least one extra symbol (press Enter) to run a simulation of several assets.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

            <Field label="Seed" htmlFor="cb-seed" help="Starting point of the random numbers. The same seed and settings always give the same paths.">
              <div data-testid="seed-field" className="flex gap-2">
                <input
                  id="cb-seed"
                  type="number"
                  min={0}
                  className="field num min-w-0 flex-1"
                  value={s.seed}
                  onFocus={() => {
                    seedStart.current = s.seed
                  }}
                  onChange={(e) => {
                    const n = Math.floor(Number(e.target.value))
                    if (Number.isFinite(n) && n >= 0) s.setSeed(n)
                  }}
                  onBlur={() => {
                    if (seedStart.current != null && seedStart.current !== useSimStore.getState().seed) commit()
                    seedStart.current = null
                  }}
                />
                <Button
                  variant="secondary"
                  icon={Dices}
                  onClick={() => {
                    s.setSeed(Math.floor(Math.random() * 1_000_000_000))
                    commit()
                  }}
                >
                  New seed
                </Button>
              </div>
            </Field>

            <Field label="Start" htmlFor="cb-start" help="First day of history to learn from (optional).">
              <input id="cb-start" type="date" className="field" value={s.start ?? ''} onChange={(e) => s.setStart(e.target.value || null)} />
            </Field>
            <Field label="End" htmlFor="cb-end" help="Last day of history to learn from (optional).">
              <input id="cb-end" type="date" className="field" value={s.end ?? ''} onChange={(e) => s.setEnd(e.target.value || null)} />
            </Field>
            <Field label="Source" htmlFor="cb-source" help="Where prices come from. Automatic picks the best available one. Sample data is synthetic and is always labelled SAMPLE.">
              <span className="relative block min-w-0">
                <select id="cb-source" className="field w-full appearance-none pr-8" value={s.source} onChange={(e) => s.setSource(e.target.value as DataSource)}>
                  {SOURCES.map((x) => (
                    <option key={x} value={x}>{sourceName(x)}</option>
                  ))}
                </select>
                <Icon icon={ChevronDown} size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
              </span>
            </Field>
            <Toggle
              label="Antithetic"
              help="Pairs each random path with its mirror image. The averages get less noisy for the same number of paths."
              checked={s.antithetic}
              disabled={!antiOk}
              title={antiOk ? undefined : `${engineLabel(s.engine)} does not support antithetic variates`}
              onChange={(v) => {
                s.setAntithetic(v)
                commit()
              }}
            />
            <Toggle
              label="Quasi Monte Carlo"
              help="Evenly spread draws (a Sobol sequence) instead of purely random ones. Often converges faster, works only for some engines."
              checked={s.qmc}
              disabled={!qmcOk}
              title={qmcOk ? undefined : `${engineLabel(s.engine)} does not support quasi Monte Carlo draws`}
              onChange={(v) => {
                s.setQmc(v)
                commit()
              }}
            />
            <PriceField id="cb-target" label="Target price" help="A price you hope to reach. The result shows the chance the path touches it at any point." value={s.target} onChange={s.setTarget} onCommit={commit} />
            <PriceField id="cb-stop" label="Stop price" help="A price you want to avoid. The result shows the chance the path touches it at any point." value={s.stop} onChange={s.setStop} onCommit={commit} />
            {extra}
          </div>
        </Advanced>
      </form>
    </aside>
  )
}
