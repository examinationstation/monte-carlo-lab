import type { ReactNode } from 'react'
import { downloadText, rowsToCsv, toolbarBtn } from '../common'

/** Draw a header + rows grid onto a canvas and download it as PNG. No-op when canvas is unavailable. */
export function tableToPng(headers: readonly string[], rows: readonly (readonly string[])[], filename: string): boolean {
  if (typeof document === 'undefined') return false
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  const pad = 8
  const rowH = 24
  ctx.font = '13px system-ui, sans-serif'
  const widths = headers.map((h, c) => Math.max(ctx.measureText(h).width, ...rows.map((r) => ctx.measureText(r[c] ?? '').width)) + pad * 2)
  const W = Math.ceil(widths.reduce((a, b) => a + b, 0))
  const H = rowH * (rows.length + 1)
  canvas.width = W
  canvas.height = H
  ctx.font = '13px system-ui, sans-serif'
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'middle'
  const draw = (cells: readonly string[], y: number, bold: boolean) => {
    let x = 0
    ctx.font = `${bold ? '600 ' : ''}13px system-ui, sans-serif`
    ctx.fillStyle = bold ? '#e8eef8' : '#111111'
    if (bold) {
      ctx.fillStyle = '#1b2a44'
      ctx.fillRect(0, y, W, rowH)
      ctx.fillStyle = '#ffffff'
    }
    cells.forEach((c, i) => {
      ctx.fillText(c ?? '', x + pad, y + rowH / 2)
      x += widths[i]
    })
    ctx.strokeStyle = '#cccccc'
    ctx.beginPath()
    ctx.moveTo(0, y + rowH)
    ctx.lineTo(W, y + rowH)
    ctx.stroke()
  }
  draw(headers, 0, true)
  rows.forEach((r, i) => draw(r, rowH * (i + 1), false))
  const url = canvas.toDataURL('image/png')
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  return true
}

/** A table with CSV and PNG export buttons. `csv` overrides the displayed (rounded) cells. */
export function ExportTable({
  headers, rows, name, csv, caption, testId,
}: {
  headers: readonly string[]
  rows: readonly (readonly ReactNode[])[]
  /** Plain-text version of `rows` used for export */
  name: string
  csv?: () => string
  caption?: string
  testId?: string
}) {
  const text = rows.map((r) => r.map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')))
  return (
    <div data-testid={testId} style={{ minWidth: 0, maxWidth: "100%" }}>
      <div className="flex justify-end gap-2 pb-2">
        <button type="button" style={toolbarBtn} aria-label={`Export ${name} PNG`} onClick={() => tableToPng(headers, text, name)}>PNG</button>
        <button
          type="button" style={toolbarBtn} aria-label={`Export ${name} CSV`}
          onClick={() => downloadText(csv ? csv() : rowsToCsv([[...headers], ...text]), `${name}.csv`)}
        >
          CSV
        </button>
      </div>
      <div
        className="overflow-x-auto pb-2" tabIndex={0} aria-label={`${name} table (scrolls sideways)`}
        style={{
          overflowX: 'auto', maxWidth: '100%', scrollbarWidth: 'thin',
          // edge fades that appear only while there is more to scroll in that direction
          background:
            'linear-gradient(to right, var(--surface), var(--surface)) left center / 24px 100% no-repeat local, ' +
            'linear-gradient(to left, var(--surface), var(--surface)) right center / 24px 100% no-repeat local, ' +
            'linear-gradient(to right, rgb(34 211 238 / .28), transparent) left center / 18px 100% no-repeat scroll, ' +
            'linear-gradient(to left, rgb(34 211 238 / .28), transparent) right center / 18px 100% no-repeat scroll',
        }}
      >
        <table className="w-full text-sm" style={{ borderCollapse: 'collapse' }}>
          {caption && <caption className="pb-1 text-left text-xs" style={{ color: 'var(--text-dim)' }}>{caption}</caption>}
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h} scope="col" className="px-2 py-1 text-left text-xs" style={{ color: 'var(--text-dim)', fontWeight: 600, borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="num px-2 py-1.5" style={{ borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
