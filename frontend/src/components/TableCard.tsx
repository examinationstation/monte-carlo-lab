import { Bookmark, BookmarkCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { TableCapture, TableColumn } from '../gallery/types'
import { MISSING, minus, plainWords } from '../lib/words'
import { SampleBadge } from './Badge'
import { Button } from './Button'
import { useTableGallery, type GalleryOriginProps } from './galleryCapture'
import type { LucideIcon } from './icons'
import { Plate } from './Plate'
import { InfoTip } from './Tooltip'

export type LedgerRow = TableCapture['rows'][number]

/** Text for one cell: a missing value reads "Not available", a leading hyphen minus becomes a true minus sign. */
export function cellText(v: string | number | null | undefined): string {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return MISSING
  return minus(String(v))
}

/**
 * A ledger sheet: alternating rows printed on glass, a sticky header and a ruler edge down the left side.
 * Same `columns` and `rows` shape as the gallery's `TableCapture`, so what you show is what the gallery keeps.
 * Pass `renderCell` for rich cells (badges, links, bars); it receives the raw value and the row.
 */
export function LedgerTable({
  columns, rows, caption, emptyText = 'Nothing to show yet.', renderCell, rowKey, maxHeight = 420, testId, ariaLabel,
}: {
  columns: TableColumn[]
  rows: LedgerRow[]
  /** Visible caption above the header (also the table's accessible name when no `ariaLabel`). */
  caption?: string
  emptyText?: string
  renderCell?: (value: string | number | null, row: LedgerRow, column: TableColumn, rowIndex: number) => ReactNode
  rowKey?: (row: LedgerRow, index: number) => string | number
  /** Scrolls inside this height (px) with the header pinned. */
  maxHeight?: number
  testId?: string
  ariaLabel?: string
}) {
  if (rows.length === 0) return <p className="m-0 rounded-[16px_4px_16px_4px] border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">{emptyText}</p>
  return (
    <div className="ledger-wrap" style={{ maxHeight }} data-testid={testId}>
      <table className="ledger" aria-label={ariaLabel}>
        {caption && <caption>{plainWords(caption)}</caption>}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.align === 'right' ? 'num-cell' : undefined}>
                {plainWords(c.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : i}>
              {columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? 'num-cell' : undefined}>
                  {renderCell ? renderCell(r[c.key] ?? null, r, c, i) : cellText(r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export interface TableCardProps {
  title: string
  subtitle?: ReactNode
  columns: TableColumn[]
  rows: LedgerRow[]
  /** A line under the table (what the numbers mean, how they were scored). */
  note?: string
  isSample?: boolean
  /** Gallery caption details: the ticker as typed and a short full-word description of the run. */
  galleryOrigin?: GalleryOriginProps
  /** false keeps the table out of the gallery and hides its Save button. Default true. */
  collect?: boolean
  icon?: LucideIcon
  /** Plain-English "how to read this table" tooltip on the tab. */
  info?: ReactNode
  toolbar?: ReactNode
  footer?: ReactNode
  testId?: string
  ariaLabel?: string
  maxHeight?: number
  emptyText?: string
  /** Escape hatch: render this instead of the default ledger (rich cells, expandable rows). `columns` and `rows` are still what the gallery keeps. */
  children?: ReactNode | ((ctx: { columns: TableColumn[]; rows: LedgerRow[] }) => ReactNode)
  renderCell?: (value: string | number | null, row: LedgerRow, column: TableColumn, rowIndex: number) => ReactNode
}

/**
 * A results or prediction table on a label tab plate, shown as a ledger. When its rows change it is collected into the
 * gallery (in idle time) and carries a Save to gallery pin, exactly like a ChartCard.
 */
export function TableCard({
  title, subtitle, columns, rows, note, isSample, galleryOrigin, collect = true, icon, info, toolbar, footer, testId, ariaLabel, maxHeight, emptyText,
  children, renderCell,
}: TableCardProps) {
  const gallery = useTableGallery({
    title, subtitle: typeof subtitle === 'string' ? subtitle : undefined, columns, rows, note, isSample, origin: galleryOrigin, collect,
  })
  const body = typeof children === 'function' ? children({ columns, rows }) : children
  return (
    <Plate
      label={plainWords(title)}
      icon={icon}
      level={3}
      ariaLabel={ariaLabel ?? title}
      testId={testId}
      className="h-full"
      bodyClassName="gap-3 !p-3 !pt-7 sm:!p-4 sm:!pt-8"
      tabExtras={
        <>
          {info != null && <InfoTip text={info} />}
          {isSample && <SampleBadge />}
        </>
      }
    >
      <div className="flex items-start gap-3 max-sm:flex-wrap">
        <div className="min-w-0 flex-1">{subtitle != null && <p className="text-xs text-muted">{subtitle}</p>}</div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          {toolbar}
          {collect && (
            <Button
              size="sm"
              variant="ghost"
              icon={gallery.pinned ? BookmarkCheck : Bookmark}
              aria-pressed={gallery.pinned}
              aria-label={gallery.pinned ? 'Saved to gallery' : 'Save to gallery'}
              title={gallery.pinned ? 'Saved to your gallery. Press to remove it from your saved items.' : 'Keep this table in your gallery'}
              disabled={!gallery.ready}
              onClick={() => void gallery.toggle()}
            >
              {gallery.pinned ? 'Saved' : 'Save'}
            </Button>
          )}
        </div>
      </div>
      {body ?? <LedgerTable columns={columns} rows={rows} maxHeight={maxHeight} emptyText={emptyText} renderCell={renderCell} ariaLabel={ariaLabel ?? title} />}
      {note && <p className="m-0 text-xs text-muted">{plainWords(note)}</p>}
      {footer != null && <div className="text-xs text-muted">{footer}</div>}
    </Plate>
  )
}
