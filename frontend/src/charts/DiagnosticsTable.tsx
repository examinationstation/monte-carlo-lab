import { Download, Table2 } from 'lucide-react'
import { IconButton } from '../components/Button'
import { TableCard } from '../components/TableCard'
import { MINUS, MISSING, fmtPct } from '../lib/format'
import { minus, paramName, plainWords } from '../lib/words'
import { downloadText, rowsToCsv } from './common'

export interface DiagnosticsTableProps {
  params?: Record<string, unknown> | null
  diagnostics?: Record<string, unknown> | null
  /** 252 equities, 365 crypto: from DataInfo.periods_per_year */
  periodsPerYear: number
  /** Show the SAMPLE badge (data.is_sample from the API). */
  isSample?: boolean
  /** Ticker as the user typed it, for the gallery caption. */
  symbol?: string
  /** Short full word description of the run, for the gallery caption. */
  runLabel?: string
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
  if (v === null || v === undefined) return MISSING
  if (typeof v === 'number') return Number.isFinite(v) ? fmtNum(v) : String(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'string') return plainWords(v, false)
  if (Array.isArray(v)) {
    const shown = v.slice(0, 8).map(fmtValue).join(', ')
    return `[${shown}${v.length > 8 ? `, … (${v.length})` : ''}]`
  }
  if (typeof v === 'object') {
    const s = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${plainWords(k, false)}: ${fmtValue(x)}`).join(', ')
    return `{${s.length > 140 ? s.slice(0, 140) + '…' : s}}`
  }
  return String(v)
}

export function fmtAnnualised(a: Annualised): string {
  const one = (x: number) => fmtPct(x, { dp: 2 })
  const v = Array.isArray(a.value) ? `[${a.value.slice(0, 8).map(one).join(', ')}${a.value.length > 8 ? ', …' : ''}]` : one(a.value)
  return a.kind === 'vol' ? `${v} volatility` : `${v} a year`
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
  // The file keeps plain ASCII minus signs so spreadsheets read the numbers; the screen uses the true minus.
  const ascii = (s: string) => s.split(MINUS).join('-')
  return rowsToCsv([['section', 'key', 'value', 'annualised'], ...rows.map((r) => [r.section, r.key, ascii(r.value), r.annualised ? ascii(r.annualised) : ''])])
}

/** A number written with a true minus sign, also inside an exponent ("1.2e−5"). */
const show = (s: string) => minus(s.replace(/e-(\d)/g, 'e−$1'))

const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'kind', label: 'Kind' },
  { key: 'value', label: 'Value in daily units', align: 'right' as const },
  { key: 'yearly', label: 'Yearly figure', align: 'right' as const },
]

/** The fitted parameters and the run diagnostics as a ledger (a prediction table in the gallery). */
export function DiagnosticsTable({ params, diagnostics, periodsPerYear, isSample, symbol, runLabel }: DiagnosticsTableProps) {
  const rows = diagnosticRows(params, diagnostics, periodsPerYear)
  const ledger = rows.map((r) => ({
    name: paramName(r.key),
    kind: r.section === 'params' ? 'Fitted parameter' : 'Diagnostic',
    value: show(r.value),
    yearly: r.annualised ? show(r.annualised) : null,
  }))
  return (
    <div data-testid={rows.length === 0 ? 'diagnostics-empty' : 'diagnostics-table'}>
      <TableCard
        title="Fitted parameters and diagnostics"
        subtitle={`Yearly figures: volatility times the square root of ${periodsPerYear}, drift times ${periodsPerYear}.`}
        icon={Table2}
        columns={COLUMNS}
        rows={ledger}
        isSample={isSample}
        collect={rows.length > 0}
        galleryOrigin={{ symbol, runLabel }}
        emptyText="No parameters yet"
        maxHeight={360}
        toolbar={
          rows.length > 0 ? (
            <IconButton icon={Download} size="sm" label="Export CSV" tip="Download the diagnostics as a CSV file" onClick={() => downloadText(diagnosticsCsv(rows), 'diagnostics.csv')} />
          ) : undefined
        }
      />
    </div>
  )
}
