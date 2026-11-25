import { Download } from 'lucide-react'
import { IconButton } from '../components/Button'
﻿import type { CSSProperties } from 'react'
import { downloadText, rowsToCsv } from './common'

export interface DiagnosticsTableProps {
  params?: Record<string, unknown> | null
  diagnostics?: Record<string, unknown> | null
  /** 252 equities, 365 crypto: from DataInfo.periods_per_year */
  periodsPerYear: number
}

export interface Annualised {
  kind: 'vol' | 'drift'
  value: number | number[]
}

const VOL_KEY = /^(sigma|vol|volatility)$|_vol$|_sigma$|^sigma_/
const VAR_KEY = /^(theta|v0)$|_var$|_variance$/
const DRIFT_KEY = /^(mu|drift)$|_mu$|_drift$|^mu_/

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isNumArr = (v: unknown): v is number[] => Array.isArray(v) && v.length > 0 && v.every(isNum)

/**
 * Annualise DAILY params only for known keys: vol * sqrt(ppy); drift * ppy;
 * daily variances (theta, v0, *_var) -> sqrt(var * ppy). Everything else returns null.
 */
export function annualise(key: string, value: unknown, ppy: number): Annualised | null {
  if (!(ppy > 0)) return null
  const k = key.toLowerCase()
  let kind: 'vol' | 'drift'
  let f: (x: number) => number
  if (VOL_KEY.test(k)) { kind = 'vol'; f = (x) => x * Math.sqrt(ppy) }
  else if (VAR_KEY.test(k)) { kind = 'vol'; f = (x) => (x >= 0 ? Math.sqrt(x * ppy) : NaN) }
  else if (DRIFT_KEY.test(k)) { kind = 'drift'; f = (x) => x * ppy }
  else return null
  if (isNum(value)) return Number.isFinite(f(value)) ? { kind, value: f(value) } : null
  if (isNumArr(value)) {
    const out = value.map(f)
    return out.every(Number.isFinite) ? { kind, value: out } : null
  }
  return null
}

export function fmtNum(x: number): string {
  if (Number.isInteger(x)) return String(x)
  const a = Math.abs(x)
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) return x.toExponential(3)
  return String(Number(x.toPrecision(5)))
}

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number') return Number.isFinite(v) ? fmtNum(v) : String(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'string') return v
  if (Array.isArray(v)) {
    const shown = v.slice(0, 8).map(fmtValue).join(', ')
    return `[${shown}${v.length > 8 ? `, … (${v.length})` : ''}]`
  }
  if (typeof v === 'object') {
    const s = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${fmtValue(x)}`).join(', ')
    return `{${s.length > 140 ? s.slice(0, 140) + '…' : s}}`
  }
  return String(v)
}

export function fmtAnnualised(a: Annualised): string {
  const one = (x: number) => `${(x * 100).toFixed(2)}%`
  const v = Array.isArray(a.value) ? `[${a.value.slice(0, 8).map(one).join(', ')}${a.value.length > 8 ? ', …' : ''}]` : one(a.value)
  return a.kind === 'vol' ? `${v} vol` : `${v}/yr`
}

export interface DiagRow {
  section: 'params' | 'diagnostics'
  key: string
  value: string
  annualised: string | null
}

export function diagnosticRows(
  params: Record<string, unknown> | null | undefined,
  diagnostics: Record<string, unknown> | null | undefined,
  ppy: number,
): DiagRow[] {
  const rows: DiagRow[] = []
  for (const [section, obj] of [['params', params], ['diagnostics', diagnostics]] as const) {
    for (const [key, value] of Object.entries(obj ?? {})) {
      // Only fitted/used params are daily-unit; diagnostics keys are never annualised.
      const a = section === 'params' ? annualise(key, value, ppy) : null
      rows.push({ section, key, value: fmtValue(value), annualised: a ? fmtAnnualised(a) : null })
    }
  }
  return rows
}

export function diagnosticsCsv(rows: DiagRow[]): string {
  return rowsToCsv([['section', 'key', 'value', 'annualised'], ...rows.map((r) => [r.section, r.key, r.value, r.annualised ?? ''])])
}

export function DiagnosticsTable({ params, diagnostics, periodsPerYear }: DiagnosticsTableProps) {
  const rows = diagnosticRows(params, diagnostics, periodsPerYear)
  if (rows.length === 0) {
    return (
      <div data-testid="diagnostics-empty" style={{ padding: 16, color: 'var(--text-dim)', textAlign: 'center' }}>
        No parameters yet
      </div>
    )
  }
  const th: CSSProperties = { textAlign: 'left', padding: '4px 8px', color: 'var(--text-dim)', fontWeight: 500, borderBottom: '1px solid var(--panel-border)' }
  const td: CSSProperties = { padding: '3px 8px', verticalAlign: 'top', fontVariantNumeric: 'tabular-nums' }
  return (
    <div data-testid="diagnostics-table" style={{ overflowX: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 8px', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>
          Annualised: vol × √{periodsPerYear}, drift × {periodsPerYear}
        </span>
        <IconButton icon={Download} size="sm" label="Export CSV" tip="Download the diagnostics as CSV" onClick={() => downloadText(diagnosticsCsv(rows), 'diagnostics.csv')} />
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: 'var(--text)' }}>
        <thead>
          <tr>
            <th style={th}>Key</th>
            <th style={th}>Value (daily)</th>
            <th style={th}>Annualised</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.section}.${r.key}`}>
              <td style={{ ...td, color: r.section === 'params' ? 'var(--text)' : 'var(--text-dim)' }}>{r.key}</td>
              <td style={td} title={r.value}>{r.value}</td>
              <td style={{ ...td, color: 'var(--accent)' }}>{r.annualised ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

