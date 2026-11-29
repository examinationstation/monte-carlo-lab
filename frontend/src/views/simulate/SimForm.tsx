import { CalendarRange, Dices, Play, Search, SlidersHorizontal, Target } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { api, type DataSource, type EngineName, type SymbolHit } from '../../api/client'
import { Advanced, Badge, Chip, ControlCard, Field, FormSection, Icon, IconButton, InfoTip, Button } from '../../components'
import { copulaFamilyName, plainWords, sourceName } from '../../lib/words'
import {
  COPULA_MAX_EXTRA, HORIZON_MAX, MAX_CELLS, MULTI_ASSET_ENGINE, N_PATHS_MAX, N_PATHS_MIN, useSimStore, type CopulaFamily,
} from '../../state/simStore'
import { engineLabel, useEngines } from '../useEngines'
import { engineMeta } from './engineMeta'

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
      // Only armed when the text really changes: an equal value is a no-op and the effect that clears it never runs.
      justPicked.current = h.symbol !== symbol
      setSymbol(h.symbol)
    }
    setOpen(false)
    setHits([])
  }

  const showList = open && hits.length > 0
  return (
    <div className="relative min-w-0">
      <Field label={label} help={help} htmlFor={id} error={error}>
        <div className="relative">
          <Icon icon={Search} size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            id={id}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="field num pl-9 font-semibold uppercase"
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
        <ul id={listId} role="listbox" aria-label="Suggestions" className="glass absolute z-30 mt-1 max-h-64 w-72 max-w-[calc(100vw-2rem)] overflow-auto p-1">
          {hits.map((h, i) => (
            <li
              key={`${h.symbol}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-[10px_3px_10px_3px] px-2 py-1.5 text-sm ${i === active ? 'bg-hover' : 'hover:bg-hover'}`}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(h)
              }}
            >
              <span className="min-w-0 truncate">
                <strong className="font-mono">{h.symbol}</strong>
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
    <div className="flex items-center gap-2" style={{ opacity: disabled ? 0.55 : 1 }}>
      <label className="flex items-center gap-2 text-sm" style={{ cursor: disabled ? 'not-allowed' : 'pointer' }} title={title}>
        <input type="checkbox" className="size-4 cursor-pointer accent-[var(--accent-1)] disabled:cursor-not-allowed" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
      <InfoTip text={help} />
    </div>
  )
}

const CAP_TONE = (ok: boolean) => (ok ? 'up' : 'neutral') as 'up' | 'neutral'

/** The Path Fan settings form (replaces the old command bar). Element ids (`cb-*`) are stable for tests and e2e. */
export function SimForm({ onRun, running }: { onRun: () => void; running: boolean }) {
  const s = useSimStore()
  const engines = useEngines()
  const info = engines.find((e) => e.name === s.engine)
  const multi = s.engine === MULTI_ASSET_ENGINE || !!info?.multi_asset
  // The API multiplies by the number of assets for multi asset engines.
  const cells = s.n_paths * s.horizon * (multi ? 1 + s.copulaSymbols.length : 1)
  const tooBig = cells > MAX_CELLS
  const dupSymbol = multi && s.copulaSymbols.includes(s.symbol.trim().toUpperCase())
  // The horizon box keeps a text draft so it can be cleared while typing; only a valid whole number reaches the store.
  const [horizonDraft, setHorizonDraft] = useState<string | null>(null)
  const horizonText = horizonDraft ?? String(s.horizon)
  const horizonNum = Number(horizonText)
  const horizonOk = horizonText.trim() !== '' && Number.isInteger(horizonNum) && horizonNum >= 1 && horizonNum <= HORIZON_MAX
  const needsSymbols = multi && s.copulaSymbols.length < 1
  const canRun = !running && !tooBig && !needsSymbols && !dupSymbol && horizonOk
  const [draft, setDraft] = useState('')
  // Without a catalogue (loading / backend down) only gbm is offered.
  const options: { name: string; available: boolean; description?: string }[] =
    engines.length > 0 ? engines : ENGINES.map((name) => ({ name, available: name === 'gbm' }))
  const antiOk = info ? info.supports_antithetic : true
  const qmcOk = info ? info.supports_qmc : true
  const meta = engineMeta(s.engine)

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
    <ControlCard
      title="Simulation settings"
      icon={SlidersHorizontal}
      description="Defaults are filled in."
      ariaLabel="Simulation settings"
      onSubmit={() => {
        if (canRun) onRun()
      }}
      actions={
        <>
          <Button type="submit" variant="primary" icon={Play} loading={running} disabled={!canRun}>
            {running ? 'Running' : 'Run'}
          </Button>
          <span className="text-xs text-muted">
            or press <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">Enter</kbd>
          </span>
          {tooBig && (
            <p role="alert" data-testid="size-hint" className="w-full text-xs text-warn">
              Paths times horizon{multi ? ' times assets' : ''} is {cells.toLocaleString('en-US')}, which is over the limit of {MAX_CELLS.toLocaleString('en-US')}. Reduce the paths or the horizon.
            </p>
          )}
        </>
      }
    >
      <FormSection title="Setup" icon={SlidersHorizontal} help="What to simulate and how many paths. More paths are smoother but slower. The horizon is in trading days." min={200}>
        <SymbolInput id="cb-symbol" label="Symbol" value={s.symbol} onChange={s.setSymbol} help="Ticker of the asset, for example SPY, Apple or Bitcoin." error={dupSymbol ? 'This symbol is also in the extra symbols list. Remove it there or pick another one.' : null} />
        <Field className="lg:col-span-2" label="Engine" htmlFor="cb-engine" help="The simulation model. The card below explains what the selected one assumes.">
          <select
            id="cb-engine"
            className="field"
            value={s.engine}
            title={info?.description ? plainWords(info.description) : undefined}
            onChange={(e) => s.setEngine(e.target.value as EngineName)}
          >
            {options.map((x) => (
              <option key={x.name} value={x.name} disabled={!x.available} title={x.description ? plainWords(x.description) : undefined}>
                {engineLabel(x.name)}
                {x.available ? '' : ' (unavailable)'}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Paths: ${s.n_paths.toLocaleString('en-US')}`} htmlFor="cb-npaths" help="How many random price paths to simulate (1,000 to 100,000).">
          <input
            id="cb-npaths"
            type="range"
            min={0}
            max={SLIDER_STEPS}
            step={1}
            value={nToPos(s.n_paths)}
            aria-label="Number of paths"
            aria-valuetext={`${s.n_paths} paths`}
            className="h-9 w-full cursor-pointer accent-[var(--accent-1)]"
            onChange={(e) => s.setNPaths(posToN(Number(e.target.value)))}
          />
        </Field>
        <Field label="Horizon (days)" htmlFor="cb-horizon" error={horizonOk ? null : `Enter a whole number of days from 1 to ${HORIZON_MAX.toLocaleString('en-US')}.`} help={`How many trading days ahead to simulate (1 to ${HORIZON_MAX.toLocaleString('en-US')}). About 252 trading days make a year.`}>
          <input
            id="cb-horizon"
            type="number"
            min={1}
            max={HORIZON_MAX}
            className="field num"
            value={horizonText}
            aria-invalid={!horizonOk}
            onChange={(e) => {
              setHorizonDraft(e.target.value)
              const n = Number(e.target.value)
              if (e.target.value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= HORIZON_MAX) s.setHorizon(n)
            }}
            onBlur={() => {
              if (horizonOk) setHorizonDraft(null)
            }}
          />
        </Field>
        <div
          data-testid="engine-info"
          className="glass lozenge flex min-w-0 items-start gap-3 p-3"
          style={{ gridColumn: '1 / -1' }}
        >
          <span className="coin" aria-hidden="true">
            <Icon icon={meta.icon} size={20} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">{engineLabel(s.engine)}</strong>
              <Badge tone="accent">{meta.family}</Badge>
              {info && <Badge tone={CAP_TONE(antiOk)} title="Supports antithetic variates">Antithetic {antiOk ? 'yes' : 'no'}</Badge>}
              {info && <Badge tone={CAP_TONE(qmcOk)} title="Supports quasi Monte Carlo with Sobol sequences">Quasi Monte Carlo {qmcOk ? 'yes' : 'no'}</Badge>}
              {multi && <Badge tone="info">Several assets</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted">{meta.plain || plainWords(info?.description)}</p>
          </div>
        </div>

        {multi && (
          <div className="flex min-w-0 flex-col gap-2" style={{ gridColumn: '1 / -1' }} data-testid="copula-box">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[200px] flex-1">
                <SymbolInput
                  id="cb-copula"
                  label={`Copula symbols (1 to ${COPULA_MAX_EXTRA} extra)`}
                  help="Other assets to simulate together with the main one, so their joint moves are kept. Type a ticker and press Enter."
                  value={draft}
                  onChange={setDraft}
                  onCommit={s.addCopulaSymbol}
                />
              </div>
              <div className="w-44">
                <Field label="Family" htmlFor="cb-family" help="Gaussian: joint moves are normal. Student T: assets crash together more often.">
                  <select id="cb-family" className="field" value={s.copulaFamily} onChange={(e) => s.setCopulaFamily(e.target.value as CopulaFamily)}>
                    <option value="gaussian">{copulaFamilyName('gaussian')}</option>
                    <option value="student_t">{copulaFamilyName('student_t')}</option>
                  </select>
                </Field>
              </div>
            </div>
            <ul className="flex flex-wrap gap-1.5" aria-label="Copula symbols">
              {s.copulaSymbols.map((c) => (
                <li key={c}>
                  <Chip mono selected onRemove={() => s.removeCopulaSymbol(c)} removeLabel={`Remove ${c}`}>
                    {c}
                  </Chip>
                </li>
              ))}
            </ul>
            {needsSymbols && (
              <p data-testid="copula-hint" className="text-xs text-warn">
                Add at least one extra symbol (press Enter) to run a simulation of several assets.
              </p>
            )}
          </div>
        )}
      </FormSection>

      <Advanced persistKey="simulate-form" hint="Dates, source, seed and price levels">
        <div className="grid min-w-0 gap-5">
          <FormSection title="Market data" icon={CalendarRange} help="Which price history the model learns from. Leave the dates empty to use everything available.">
        <Field label="Start" htmlFor="cb-start" help="First day of history to learn from (optional).">
          <input id="cb-start" type="date" className="field" value={s.start ?? ''} onChange={(e) => s.setStart(e.target.value || null)} />
        </Field>
        <Field label="End" htmlFor="cb-end" help="Last day of history to learn from (optional).">
          <input id="cb-end" type="date" className="field" value={s.end ?? ''} onChange={(e) => s.setEnd(e.target.value || null)} />
        </Field>
        <Field label="Source" htmlFor="cb-source" help="Where prices come from. Automatic picks the best available one. Sample data is synthetic and is always labelled SAMPLE.">
          <select id="cb-source" className="field" value={s.source} onChange={(e) => s.setSource(e.target.value as DataSource)}>
            {SOURCES.map((x) => (
              <option key={x} value={x}>{sourceName(x)}</option>
            ))}
          </select>
        </Field>
          </FormSection>
          <FormSection title="Variance and seed" icon={Dices} help="Antithetic and quasi Monte Carlo draws reduce noise for the same number of paths. The same seed and settings always give the same paths.">
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pb-1">
          <Toggle
            label="Antithetic"
            help="Pairs each random path with its mirror image. The averages get less noisy for the same number of paths."
            checked={s.antithetic}
            disabled={!antiOk}
            title={antiOk ? undefined : `${engineLabel(s.engine)} does not support antithetic variates`}
            onChange={s.setAntithetic}
          />
          <Toggle
            label="Quasi Monte Carlo"
            help="Evenly spread draws (a Sobol sequence) instead of purely random ones. Often converges faster, works only for some engines."
            checked={s.qmc}
            disabled={!qmcOk}
            title={qmcOk ? undefined : `${engineLabel(s.engine)} does not support quasi Monte Carlo draws`}
            onChange={s.setQmc}
          />
        </div>
        <Field label="Seed" htmlFor="cb-seed" help="Starting point of the random numbers. The same seed and settings always give the same paths.">
          <div className="flex gap-1.5">
            <input
              id="cb-seed"
              type="number"
              min={0}
              className="field num"
              value={s.seed}
              onChange={(e) => {
                const n = Math.floor(Number(e.target.value))
                if (Number.isFinite(n) && n >= 0) s.setSeed(n)
              }}
            />
            <IconButton icon={Dices} variant="secondary" label="Randomise seed" onClick={() => s.setSeed(Math.floor(Math.random() * 1_000_000_000))} />
          </div>
        </Field>
          </FormSection>
          <FormSection title="Price levels, optional" icon={Target} help="Add a target and a stop to learn how likely the price is to touch them on the way.">
        <Field label="Target price (optional)" htmlFor="cb-target" help="A price you hope to reach. The result shows the chance the path touches it at any point.">
          <input id="cb-target" type="number" min={0} step="any" className="field num" value={s.target ?? ''} onChange={(e) => s.setTarget(parseOptNumber(e.target.value))} />
        </Field>
        <Field label="Stop price (optional)" htmlFor="cb-stop" help="A price you want to avoid. The result shows the chance the path touches it at any point.">
          <input id="cb-stop" type="number" min={0} step="any" className="field num" value={s.stop ?? ''} onChange={(e) => s.setStop(parseOptNumber(e.target.value))} />
        </Field>
          </FormSection>
        </div>
      </Advanced>
    </ControlCard>
  )
}
