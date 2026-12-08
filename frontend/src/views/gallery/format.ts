import type { GalleryItem, TableCapture } from '../../gallery/types'
import { fmtInt, fmtNumber } from '../../lib/format'
import { fmtDate, minus } from '../../lib/words'

/** '25 November 2026' (never an ISO date). */
export function longDate(ms: number): string {
  return Number.isNaN(new Date(ms).getTime()) ? '' : fmtDate(ms)
}

/** A ticker such as BTC-USD or BRK.B is data and stays as typed. */
const TICKER_PART = /^[A-Z]{1,5}$/

/**
 * Display safety net: the capturing views already write full words, but anything with an underscore, a dash
 * between words or an en or em dash is turned into plain words here. Tickers are left alone.
 */
export function tidy(s: string | undefined | null): string {
  if (!s) return ''
  return s
    .replace(/_/g, ' ')
    .replace(/\s*[–—]\s*/g, ', ')
    .replace(/\b([A-Za-z]+)-([A-Za-z]+)\b/g, (m, a: string, b: string) => (TICKER_PART.test(a) && TICKER_PART.test(b) ? m : `${a} ${b}`))
}

/** A cell as shown on screen. */
export function cellText(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return ''
    return fmtNumber(v, { dp: Math.min(6, (String(Math.abs(v)).split('.')[1] ?? '').replace(/e.*$/, '').length) })
  }
  return minus(tidy(v))
}

/** A file name made of words: "Forecast leaderboard SPY 25 November 2026". No extension, no path characters. */
export function fileBaseName(item: Pick<GalleryItem, 'title' | 'origin' | 'createdAt'>): string {
  const parts = [tidy(item.title), item.origin.symbol, longDate(item.createdAt)].filter(Boolean)
  return parts.join(' ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function csvCell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The table exactly as captured, as CSV text. */
export function tableToCsv(t: Pick<TableCapture, 'columns' | 'rows'>): string {
  const head = t.columns.map((c) => csvCell(c.label)).join(',')
  const body = t.rows.map((r) => t.columns.map((c) => csvCell(r[c.key])).join(','))
  return [head, ...body].join('\r\n') + '\r\n'
}

/** Saves a blob through a temporary link. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function plural(n: number, one: string, many: string): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`
}
