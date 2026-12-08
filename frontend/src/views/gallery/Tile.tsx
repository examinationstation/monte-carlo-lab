import { Pin, PinOff, Table2, ChartLine } from 'lucide-react'
import { memo } from 'react'
import { Icon, SampleBadge } from '../../components'
import type { GalleryItem } from '../../gallery/types'
import { Cover } from './Cover'
import { viewName } from './filters'
import { cellText, longDate, tidy } from './format'

/** The first four rows and four columns of a table, as a small printed ledger. */
function MiniLedger({ item }: { item: GalleryItem & { kind: 'table' } }) {
  const cols = item.columns.slice(0, 4)
  const rows = item.rows.slice(0, 4)
  return (
    <div className="gx-photo gx-paper" aria-hidden="true">
      <div className="gx-ledger-mini" style={{ ['--cols' as string]: cols.length || 1 }}>
        <div className="gx-lrow gx-lhead">
          {cols.map((c) => (
            <span key={c.key} className={c.align === 'right' ? 'gx-r' : undefined}>{tidy(c.label)}</span>
          ))}
        </div>
        {rows.map((r, i) => (
          <div className="gx-lrow" key={i}>
            {cols.map((c) => (
              <span key={c.key} className={c.align === 'right' ? 'gx-r' : undefined}>{cellText(r[c.key])}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export const Tile = memo(function Tile({ item, onOpen, onTogglePin }: { item: GalleryItem; onOpen: (id: string) => void; onTogglePin: (item: GalleryItem) => void }) {
  const title = tidy(item.title)
  return (
    <div className="card card-interactive gx-print" data-testid="gallery-tile" data-kind={item.kind} data-pinned={item.pinned ? 'true' : 'false'}>
      <button type="button" className="gx-open" aria-label={`Open ${title}`} onClick={() => onOpen(item.id)}>
        {item.kind === 'table' ? (
          <MiniLedger item={item} />
        ) : (
          <div className="gx-photo">
            {item.thumbnail && !item.is3d ? (
              <img src={item.thumbnail} alt="" loading="lazy" draggable={false} />
            ) : (
              <Cover seed={item.contentKey} is3d={item.is3d} />
            )}
          </div>
        )}
        <div className="gx-cap">
          <h3>{title}</h3>
          <div className="gx-meta">
            <span className="inline-flex items-center gap-1">
              <Icon icon={item.kind === 'table' ? Table2 : ChartLine} size={13} />
              {viewName(item.origin.view)}
            </span>
            {item.origin.symbol && <span className="gx-tk">{item.origin.symbol}</span>}
            <span>{longDate(item.createdAt)}</span>
            {item.pinned && (
              <span className="gx-saved" data-testid="gallery-pin-badge">
                <Icon icon={Pin} size={12} />
                Saved
              </span>
            )}
            {item.isSample && <SampleBadge />}
          </div>
        </div>
      </button>
      <button
        type="button"
        className="gx-pin"
        aria-pressed={item.pinned}
        aria-label={item.pinned ? `Remove ${title} from saved` : `Save ${title}`}
        onClick={() => onTogglePin(item)}
      >
        <Icon icon={item.pinned ? PinOff : Pin} size={16} />
      </button>
    </div>
  )
})
