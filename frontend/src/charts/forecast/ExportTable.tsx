import type { ReactNode } from 'react'
import { Download, ImageDown, type LucideIcon } from 'lucide-react'
import { Button, TableCard, type GalleryOriginProps } from '../../components'
import { downloadText, rowsToCsv } from '../common'
import { readThemeTokens } from '../plotTheme'

/** Draw a header + rows grid onto a canvas and download it as PNG. No-op when canvas is unavailable. */
export function tableToPng(headers: readonly string[], rows: readonly (readonly string[])[], filename: string): boolean {
  if (typeof document === 'undefined') return false
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  const t = readThemeTokens()
  const pad = 8
  const rowH = 24
  ctx.font = `12px ${t.fontSans}`
  const widths = headers.map((h, c) => Math.max(ctx.measureText(h).width, ...rows.map((r) => ctx.measureText(r[c] ?? '').width)) + pad * 2)
  const W = Math.ceil(widths.reduce((a, b) => a + b, 0))
  const H = rowH * (rows.length + 1)
  canvas.width = W
  canvas.height = H
  ctx.font = `12px ${t.fontSans}`
  ctx.fillStyle = t.surface
  ctx.fillRect(0, 0, W, H)
  ctx.textBaseline = 'middle'
  const draw = (cells: readonly string[], y: number, bold: boolean) => {
    let x = 0
    ctx.font = `${bold ? '600 ' : ''}12px ${t.fontSans}`
    ctx.fillStyle = t.text
    if (bold) {
      ctx.fillStyle = t.surface2
      ctx.fillRect(0, y, W, rowH)
      ctx.fillStyle = t.text
    }
    cells.forEach((c, i) => {
      ctx.fillText(c ?? '', x + pad, y + rowH / 2)
      x += widths[i]
    })
    ctx.strokeStyle = t.border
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

/**
 * A results table on a label tab plate (a `TableCard`, so it is collected into the gallery) with CSV and PNG export
 * buttons. `name` is the file name stem of the exports (a file name, not shown as text); `csv` overrides the displayed
 * cells with raw values.
 */
export function ExportTable({
  title, subtitle, headers, rows, name, csv, caption, testId, icon, info, isSample, galleryOrigin, collect = true, numericFrom = 1, maxHeight,
}: {
  /** Full word title written on the plate's tab; also the table's accessible name. */
  title: string
  subtitle?: ReactNode
  headers: readonly string[]
  rows: readonly (readonly ReactNode[])[]
  name: string
  csv?: () => string
  /** The line under the table. */
  caption?: string
  testId?: string
  icon?: LucideIcon
  info?: ReactNode
  isSample?: boolean
  galleryOrigin?: GalleryOriginProps
  collect?: boolean
  /** Columns from this index on are right aligned numbers (default 1; pass headers.length for none). */
  numericFrom?: number
  maxHeight?: number
}) {
  const text = rows.map((r) => r.map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')))
  const columns = headers.map((h, i) => ({ key: `c${i}`, label: h, align: i >= numericFrom ? ('right' as const) : undefined }))
  const data = text.map((r) => Object.fromEntries(r.map((c, i) => [`c${i}`, c])))
  return (
    <TableCard
      title={title}
      subtitle={subtitle}
      icon={icon}
      info={info}
      columns={columns}
      rows={data}
      note={caption}
      isSample={isSample}
      galleryOrigin={galleryOrigin}
      collect={collect}
      testId={testId}
      ariaLabel={title}
      maxHeight={maxHeight}
      toolbar={
        <>
          <Button size="sm" variant="ghost" icon={ImageDown} aria-label={`Export ${title} PNG`} onClick={() => tableToPng(headers, text, name)}>
            Image
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={Download}
            aria-label={`Export ${title} CSV`}
            onClick={() => downloadText(csv ? csv() : rowsToCsv([[...headers], ...text]), `${name}.csv`)}
          >
            CSV
          </Button>
        </>
      }
    />
  )
}
