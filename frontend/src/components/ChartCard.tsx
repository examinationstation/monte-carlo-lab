import { Bookmark, BookmarkCheck, Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { plainWords } from '../lib/words'
import { SampleBadge } from './Badge'
import { Button, IconButton } from './Button'
import { Card } from './Card'
import { useChartGallery, type GalleryOriginProps } from './galleryCapture'
import { useEscape } from './hooks'
import { type LucideIcon } from './icons'
import { ViewSwap } from './motion/ViewSwap'
import { InfoTip } from './Tooltip'

export interface ChartCardProps {
  title: string
  subtitle?: ReactNode
  /** Second subtitle line (for example the fit window), under the subtitle. */
  subtitleExtra?: ReactNode
  /** Edge to edge below 768 px (.chart-bleed). */
  bleed?: boolean
  /** Short text under the chart, above the footer (for example how to interact with it). */
  hint?: ReactNode
  /** Cross fades the body when this key changes (ViewSwap keeps the card height). */
  bodyKey?: string
  /** Plain-English "how to read this chart" tooltip next to the title. */
  info?: ReactNode
  /** Ignored since Wave 13 (no header icons). */
  icon?: LucideIcon
  /** Accessible name of the region (defaults to the title). */
  ariaLabel?: string
  /** One or two sentences with the key numbers, for screen readers (and an aria-describedby on the chart). */
  summary?: string
  /** Extra header buttons (export CSV, legend toggles ...). */
  toolbar?: ReactNode
  /** Show the SAMPLE badge (data.is_sample from the API). */
  isSample?: boolean
  /** Chart height in px (default 420). The render function receives the fullscreen height. */
  height?: number
  fullscreenable?: boolean
  footer?: ReactNode
  testId?: string
  /** Where the figure came from, for the gallery caption: the ticker as typed and a short full-word run description. */
  galleryOrigin?: GalleryOriginProps
  /** Gallery title (default: the card title). Full words, no underscores or dashes. */
  galleryTitle?: string
  /** false keeps this chart out of the gallery and hides its Save button. Default true. */
  collect?: boolean
  /** The chart, or a function of { height, fullscreen } that returns it. */
  children: ReactNode | ((ctx: { height: number; fullscreen: boolean }) => ReactNode)
}

/**
 * A chart in a Card: header (title, info tip, SAMPLE badge, toolbar, Save to gallery, fullscreen), the plot area and an
 * optional caption. Charts inside should fill the width and use the `height` they are given. Once the plot has drawn,
 * the figure is collected into the gallery (see `galleryOrigin`, `galleryTitle`, `collect`).
 */
export function ChartCard({
  title, subtitle, subtitleExtra, info, ariaLabel, summary, toolbar, isSample, height = 420, fullscreenable = true, footer, testId, galleryOrigin, galleryTitle,
  collect = true, bleed = false, hint, bodyKey, children,
}: ChartCardProps) {
  const [full, setFull] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [slotH, setSlotH] = useState(0)
  const [vh, setVh] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  const sumId = useId()
  useEscape(full, () => setFull(false))
  const gallery = useChartGallery(body, {
    title: galleryTitle ?? title,
    subtitle: typeof subtitle === 'string' ? subtitle : undefined,
    origin: galleryOrigin,
    isSample,
    collect,
  }, full)
  useEffect(() => {
    if (!full) return
    const prev = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    const onResize = () => setVh(window.innerHeight)
    onResize()
    window.addEventListener('resize', onResize)
    return () => {
      document.documentElement.style.overflow = prev
      window.removeEventListener('resize', onResize)
    }
  }, [full])
  useEffect(() => {
    // Plotly needs a nudge when the box changes size.
    const raf = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    return () => cancelAnimationFrame(raf)
  }, [full])

  const h = full ? Math.max(260, vh - 160) : height
  const actions = (
    <>
      {toolbar}
      {collect && (
        <Button
          size="sm"
          variant="ghost"
          icon={gallery.pinned ? BookmarkCheck : Bookmark}
          aria-pressed={gallery.pinned}
          aria-label={gallery.pinned ? 'Saved to gallery' : 'Save to gallery'}
          title={gallery.pinned ? 'Saved to your gallery. Press to remove it from your saved items.' : 'Keep this chart in your gallery'}
          disabled={!gallery.ready}
          onClick={() => void gallery.toggle()}
        >
          <span className="hidden sm:inline">{gallery.pinned ? 'Saved' : 'Save'}</span>
        </Button>
      )}
      {fullscreenable && (
        <IconButton
          icon={full ? Minimize2 : Maximize2}
          size="sm"
          label={full ? 'Exit fullscreen' : 'Fullscreen'}
          aria-pressed={full}
          onClick={() => {
            setSlotH(slot.current?.offsetHeight ?? 0)
            setFull((f) => !f)
          }}
        />
      )}
    </>
  )
  const card = (
    <Card
      title={plainWords(title)}
      level={3}
      subtitle={subtitleExtra != null ? (<>{subtitle}<span className="mt-1 block">{subtitleExtra}</span></>) : subtitle}
      titleExtras={
        <>
          {info != null && <InfoTip text={info} label={`About ${plainWords(title)}`} />}
          {isSample && <SampleBadge className="ml-1" />}
        </>
      }
      actions={actions}
      ariaLabel={ariaLabel ?? title}
      testId={testId}
      fullscreen={full}
      className={`card-chart ${full ? 'fixed inset-2 z-[60] m-0 flex flex-col overflow-auto' : 'h-full'} ${bleed && !full ? 'chart-bleed' : ''}`}
      style={full ? { height: 'calc(100% - 16px)' } : undefined}
    >
      {summary && (
        <p id={sumId} className="sr-only">
          {summary}
        </p>
      )}
      <div ref={body} className="min-w-0" role={summary ? 'group' : undefined} aria-describedby={summary ? sumId : undefined} data-summary-id={summary ? sumId : undefined} data-chart-body>
        {bodyKey != null ? (
          <ViewSwap viewKey={bodyKey}>{typeof children === 'function' ? children({ height: h, fullscreen: full }) : children}</ViewSwap>
        ) : typeof children === 'function' ? (
          children({ height: h, fullscreen: full })
        ) : (
          children
        )}
      </div>
      {hint != null && <div className="mt-2 text-xs text-muted">{hint}</div>}
      {footer != null && <div className="mt-3 text-xs text-muted">{footer}</div>}
    </Card>
  )
  // Fullscreen renders the card in a portal on <body>: `position: fixed` inside the page is trapped by any ancestor with a
  // transform or filter. The inline slot keeps its height.
  return (
    <div className="min-w-0">
      <div ref={slot} style={full ? { minHeight: slotH } : undefined} className="min-w-0 [&>*]:h-full">
        {full ? null : card}
      </div>
      {full && typeof document !== 'undefined' ? createPortal(card, document.body) : null}
    </div>
  )
}
