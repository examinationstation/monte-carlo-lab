import { useState } from 'react'
import type { SimResult } from '../api/client'
import { useSimStore } from '../state/simStore'
import { useEngines } from './useEngines'

const fmtNum = (v: number) => String(Number(v.toPrecision(6)))

/** Compact read-only rendering for lists / matrices / other non-scalar params. */
export function compact(v: unknown): string {
  const round = (x: unknown): unknown =>
    typeof x === 'number' ? Number(x.toPrecision(4)) : Array.isArray(x) ? x.map(round) : x
  const s = JSON.stringify(round(v)) ?? String(v)
  return s.length > 90 ? `${s.slice(0, 87)}…` : s
}

function ParamRow({ name, fitted, ppy }: { name: string; fitted: unknown; ppy: number }) {
  const override = useSimStore((s) => s.overrides[name])
  const setOverride = useSimStore((s) => s.setOverride)
  const resetOverride = useSimStore((s) => s.resetOverride)
  const [draft, setDraft] = useState<string | null>(null)
  const isOverride = override !== undefined

  if (typeof fitted !== 'number') {
    return (
      <div className="flex flex-col gap-1 text-sm" data-testid={`param-${name}`}>
        <span className="text-xs" style={{ color: 'var(--text-dim)' }}>{name} (read-only)</span>
        <code className="break-all text-xs">{compact(fitted)}</code>
      </div>
    )
  }
  const current = override ?? fitted
  const helper =
    name === 'mu' ? `daily; ≈ ${(current * ppy * 100).toFixed(1)}% annualised`
    : name === 'sigma' ? `daily; ≈ ${(current * Math.sqrt(ppy) * 100).toFixed(1)}% annualised`
    : 'daily units'
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid={`param-${name}`}>
      <label htmlFor={`param-${name}`} className="text-xs" style={{ color: isOverride ? 'var(--c1)' : 'var(--text-dim)' }}>
        {name}
        {isOverride ? ' (override)' : ''}
      </label>
      <div className="flex gap-1">
        <input
          id={`param-${name}`}
          type="number"
          step="any"
          value={draft ?? fmtNum(current)}
          className="w-full min-w-0 rounded-lg px-2 py-1"
          style={{
            background: 'transparent',
            color: 'var(--text)',
            border: `1px solid ${isOverride ? 'var(--c1)' : 'var(--panel-border)'}`,
          }}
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
          <button
            type="button"
            aria-label={`Reset ${name}`}
            className="cursor-pointer rounded-lg px-2"
            style={{ border: '1px solid var(--c1)', color: 'var(--c1)' }}
            onClick={() => {
              setDraft(null)
              resetOverride(name)
            }}
          >
            ↺
          </button>
        )}
      </div>
      <span className="text-xs" style={{ color: 'var(--text-dim)' }}>{helper}</span>
    </div>
  )
}

/** Collapsible fitted-params editor. Edits become engine_params overrides on the next run. */
export function EngineParams({ result }: { result: SimResult | undefined }) {
  const [open, setOpen] = useState(false)
  const engine = useSimStore((s) => s.engine)
  const symbol = useSimStore((s) => s.symbol)
  const nOverrides = useSimStore((s) => Object.keys(s.overrides).length)
  const info = useEngines().find((e) => e.name === engine)

  // Only show params that belong to the current selection.
  const fresh = result && result.engine === engine && result.data.symbol.toUpperCase() === symbol.trim().toUpperCase()
  const keys = (info?.param_keys ?? []).filter((k) => fresh && k in result.params)

  return (
    <section className="glass px-4 py-2" data-testid="engine-params">
      <button
        type="button"
        className="cursor-pointer text-sm font-semibold"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '▾' : '▸'} Engine parameters{nOverrides > 0 ? ` (${nOverrides} override${nOverrides > 1 ? 's' : ''})` : ''}
      </button>
      {open &&
        (keys.length > 0 && result ? (
          <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            {keys.map((k) => (
              <ParamRow key={`${result.run_id}-${k}`} name={k} fitted={result.params[k]} ppy={result.data.periods_per_year} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm" style={{ color: 'var(--text-dim)' }}>
            Run this engine on this symbol to see its fitted parameters.
          </p>
        ))}
    </section>
  )
}
