import type { ChartCapture, GalleryItem } from '../types'
import { asDraw } from './plotlyDraw'
import { thinDeep } from './normalise'

export const THUMB_WIDTH = 480
export const THUMB_HEIGHT = 300
/** Points kept per trace in a thumbnail (it is 480 pixels wide). */
const THUMB_POINTS = 600

type Job = { item: GalleryItem; done: (id: string, png: string) => void }
const queue: Job[] = []
let running = false

function idle(fn: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (typeof ric === 'function') ric(fn, { timeout: 1500 })
  else setTimeout(fn, 60)
}

const GL_TO_SVG: Record<string, string> = { scattergl: 'scatter', heatmapgl: 'heatmap', pointcloud: 'scatter' }

function themeSurface(): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()
    if (v) return v
  } catch {
    /* fall through */
  }
  return '#0d1322'
}

function isClear(c: unknown): boolean {
  return typeof c !== 'string' || c === '' || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)
}

/** The 2D figure redrawn small: GL traces become plain traces (no WebGL context), long traces thinned, chrome removed, theme kept. */
export function thumbnailFigure(item: ChartCapture): { data: unknown[]; layout: Record<string, unknown> } {
  const data = (thinDeep(item.figure.data, THUMB_POINTS) as Record<string, unknown>[]).map((t) => {
    const type = typeof t.type === 'string' ? t.type : 'scatter'
    return { ...t, type: GL_TO_SVG[type] ?? type }
  })
  const base = JSON.parse(JSON.stringify(item.figure.layout ?? {})) as Record<string, unknown>
  const font = { ...((base.font as Record<string, unknown>) ?? {}), size: 10 }
  const layout: Record<string, unknown> = {
    ...base,
    width: THUMB_WIDTH,
    height: THUMB_HEIGHT,
    autosize: false,
    title: { text: '' },
    showlegend: false,
    font,
    margin: { l: 44, r: 14, t: 14, b: 34, pad: 0 },
  }
  delete layout.images
  delete layout.updatemenus
  delete layout.sliders
  delete layout.uirevision
  if (isClear(base.paper_bgcolor)) layout.paper_bgcolor = themeSurface()
  return { data, layout }
}

async function render(item: GalleryItem): Promise<string | null> {
  if (item.kind !== 'chart' || item.is3d) return null
  if (typeof document === 'undefined') return null
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null
  const { loadPlotly } = await import('../../charts/usePlotly')
  const P = asDraw(await loadPlotly())
  const div = document.createElement('div')
  div.setAttribute('aria-hidden', 'true')
  div.style.cssText = `position:fixed;left:-10000px;top:0;width:${THUMB_WIDTH}px;height:${THUMB_HEIGHT}px;pointer-events:none;`
  document.body.appendChild(div)
  try {
    const { data, layout } = thumbnailFigure(item)
    await P.newPlot(div, data, layout, {
      staticPlot: true,
      displayModeBar: false,
      displaylogo: false,
      showSendToCloud: false,
      showEditInChartStudio: false,
      responsive: false,
    })
    return await P.toImage(div, { format: 'png', width: THUMB_WIDTH, height: THUMB_HEIGHT, scale: 1 })
  } finally {
    try {
      P.purge(div)
    } catch {
      /* already gone */
    }
    div.remove()
  }
}

function pump(): void {
  if (running) return
  const job = queue.shift()
  if (!job) return
  running = true
  idle(() => {
    void render(job.item)
      .then((png) => {
        if (png) job.done(job.item.id, png)
      })
      .catch(() => undefined)
      .finally(() => {
        running = false
        pump()
      })
  })
}

/** Queues a thumbnail for a 2D chart. Jobs run one at a time, in browser idle time. */
export function enqueueThumbnail(item: GalleryItem, done: (id: string, png: string) => void): void {
  if (item.kind !== 'chart' || item.is3d || item.thumbnail) return
  queue.push({ item, done })
  pump()
}
