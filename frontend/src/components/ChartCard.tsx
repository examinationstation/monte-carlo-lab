import { Box, Maximize2, Minimize2, RotateCcw, Square, Layers, ArrowDownToLine, ArrowRightFromLine } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CAMERA_PRESETS, type CameraPreset } from '../charts/plotTheme'
import { SampleBadge } from './Badge'
import { IconButton } from './Button'
import { useEscape } from './hooks'
import { Icon, type LucideIcon } from './icons'
import { Segmented } from './Inputs'
import { Reveal } from './motion/Reveal'
import { InfoTip } from './Tooltip'

export type ChartMode = '2d' | '3d'

/**
 * Reset-camera (and optional Iso / Top / Side preset) buttons for a gl3d plot.
 * `plotRef` is the ref returned by usePlotly (or TerrainChart's `cameraRef`).
 */
export function CameraControls({ plotRef, presets = false, onReset }: { plotRef?: RefObject<HTMLDivElement | null>; presets?: boolean; onReset?: () => void }) {
  // usePlotly is imported on click so the components barrel never pulls plotly.js in by itself.
  const go = (p: CameraPreset) => void import('../charts/usePlotly').then((m) => m.setSceneCamera(plotRef?.current ?? null, CAMERA_PRESETS[p]))
  return (
    <div role="group" aria-label="Camera" className="flex items-center gap-0.5">
      <IconButton icon={RotateCcw} size="sm" label="Reset camera" onClick={() => (onReset ? onReset() : go('iso'))} />
      {presets && (
        <>
          <IconButton icon={Layers} size="sm" label="Isometric view" onClick={() => go('iso')} />
          <IconButton icon={ArrowDownToLine} size="sm" label="Top view" onClick={() => go('top')} />
          <IconButton icon={ArrowRightFromLine} size="sm" label="Side view" onClick={() => go('side')} />
        </>
      )}
    </div>
  )
}

export interface ChartCardProps {
  title: string
  subtitle?: ReactNode
  /** Plain-English "how to read this chart" tooltip next to the title. */
  info?: ReactNode
  icon?: LucideIcon
  /** Accessible name of the region (defaults to the title). */
  ariaLabel?: string
  /** One or two sentences with the key numbers, for screen readers (and an aria-describedby on the chart). */
  summary?: string
  /** Extra header buttons (export CSV, legend toggles ...). */
  toolbar?: ReactNode
  /** 2D/3D toggle: pass `mode` and `onModeChange` to show it. */
  mode?: ChartMode
  onModeChange?: (m: ChartMode) => void
  /** Labels for the two modes (default "2D" / "3D"), e.g. { '2d': '2D fan', '3d': '3D cloud' }. */
  modeLabels?: { '2d': string; '3d': string }
  /** true, or a reason string, disables the 3D option (for example "needs WebGL"). */
  disable3d?: boolean | string
  /** Shows camera buttons (visible in 3D mode, or always when no `mode` is given) wired to this plot element. */
  cameraRef?: RefObject<HTMLDivElement | null>
  /** Add Iso / Top / Side preset buttons next to Reset camera. */
  cameraPresets?: boolean
  /** Override what "Reset camera" does. */
  onResetCamera?: () => void
  /** Show the SAMPLE badge (data.is_sample from the API). */
  isSample?: boolean
  /** Chart height in px (default 420). The render function receives the fullscreen height. */
  height?: number
  fullscreenable?: boolean
  footer?: ReactNode
  testId?: string
  /** The chart, or a function of { height, fullscreen, mode } that returns it. */
  children: ReactNode | ((ctx: { height: number; fullscreen: boolean; mode: ChartMode }) => ReactNode)
}

/**
 * A chart panel: title, subtitle, info tooltip, SAMPLE badge, 2D/3D toggle, camera buttons, toolbar slot and a
 * fullscreen button (Esc exits). Charts inside should fill the width and use the `height` they are given.
 */
export function ChartCard({
  title, subtitle, info, icon, ariaLabel, summary, toolbar, mode, onModeChange, modeLabels, disable3d, cameraRef, cameraPresets, onResetCamera,
  isSample, height = 420, fullscreenable = true, footer, testId, children,
}: ChartCardProps) {
  const [full, setFull] = useState(false)
  const slot = useRef<HTMLDivElement>(null)
  const [slotH, setSlotH] = useState(0)
  const [vh, setVh] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  const sumId = useId()
  useEscape(full, () => setFull(false))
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

  const labels = modeLabels ?? { '2d': '2D', '3d': '3D' }
  const m: ChartMode = mode ?? '2d'
  const h = full ? Math.max(260, vh - 170) : height
  const show3dTools = cameraRef != null || onResetCamera != null ? (mode ? mode === '3d' : true) : false
  const disabled3d = !!disable3d
  const card = (
    <section
      aria-label={ariaLabel ?? title}
      data-testid={testId}
      data-fullscreen={full || undefined}
      className={`glass flex min-w-0 flex-col gap-3 p-4 ${full ? 'fixed inset-2 z-[60] overflow-auto bg-surface' : ''}`}
      style={full ? { background: 'var(--surface)' } : undefined}
    >
      <div className="flex items-start gap-3 max-sm:flex-wrap">
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-base font-semibold">
            {icon && <Icon icon={icon} size={18} className="text-accent" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
            {info != null && <InfoTip text={info} />}
            {isSample && <SampleBadge />}
          </h3>
          {subtitle != null && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 max-sm:w-full max-sm:flex-wrap">
          {mode && onModeChange && (
            <Segmented<ChartMode>
              size="sm"
              label={`${title} view`}
              value={m}
              onChange={onModeChange}
              options={[
                { value: '2d', label: labels['2d'], icon: Square },
                { value: '3d', label: labels['3d'], icon: Box, disabled: disabled3d },
              ]}
            />
          )}
          {disabled3d && typeof disable3d === 'string' && <span className="text-xs text-muted">{disable3d}</span>}
          {show3dTools && <CameraControls plotRef={cameraRef} presets={cameraPresets} onReset={onResetCamera} />}
          {toolbar}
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
        </div>
      </div>
      {summary && (
        <p id={sumId} className="sr-only">
          {summary}
        </p>
      )}
      <div className="min-w-0" role={summary ? 'group' : undefined} aria-describedby={summary ? sumId : undefined} data-chart-body>
        {typeof children === 'function' ? children({ height: h, fullscreen: full, mode: m }) : children}
      </div>
      {footer != null && <div className="text-xs text-muted">{footer}</div>}
    </section>
  )
  // Fullscreen renders the card in a portal on <body>: `position: fixed` inside the page is trapped by any ancestor with a
  // transform, filter or backdrop-filter (reveals, view transition, .glass sections). The inline slot keeps its height.
  return (
    <Reveal className="min-w-0 [&>*]:h-full">
      <div ref={slot} style={full ? { minHeight: slotH } : undefined} className="min-w-0">
        {full ? null : card}
      </div>
      {full && typeof document !== 'undefined' ? createPortal(card, document.body) : null}
    </Reveal>
  )
}
