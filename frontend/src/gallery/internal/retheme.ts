import { contrastRatio, parseColor, plotBaseLayout, readThemeTokens, withAlpha } from '../../charts/plotTheme'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * A stored figure keeps the colours of the theme it was drawn in. Before it is drawn again (lightbox, thumbnail),
 * its text, grid and background colours are replaced by the current theme's, so a chart made in the dark theme
 * stays readable in the light theme and the other way round. Series colours and the data are left untouched.
 */
export function rethemeFigure(data: unknown[], layout: Obj): { data: unknown[]; layout: Obj } {
  const tokens = readThemeTokens()
  const base = plotBaseLayout(tokens) as unknown as Obj
  const clear = withAlpha(tokens.bg, 0)
  // A series colour that nearly vanishes on the current background (for example the dark ink price line of a
  // chart made in the light theme, viewed in the dark theme) takes the current text colour instead.
  const fix = (c: unknown) => {
    if (typeof c !== 'string') return c
    const rgba = parseColor(c)
    if (!rgba || rgba[3] < 0.35) return c
    const opaque = withAlpha(c, 1 / rgba[3])
    return contrastRatio(opaque, tokens.bg) < 2.6 ? tokens.text : c
  }
  const axis2d = base.xaxis as Obj
  const scene = base.scene as Obj
  const axis3d = scene.xaxis as Obj
  const out: Obj = { ...layout }
  for (const k of ['paper_bgcolor', 'plot_bgcolor', 'hoverlabel', 'modebar']) out[k] = base[k]
  out.font = { ...(isObj(layout.font) ? layout.font : {}), ...(base.font as Obj) }
  out.legend = { ...(isObj(layout.legend) ? layout.legend : {}), font: (base.legend as Obj).font, bgcolor: clear }
  if (isObj(layout.title)) out.title = { ...layout.title, font: { ...(isObj(layout.title.font) ? layout.title.font : {}), color: (base.font as Obj).color } }
  const textDim = (axis2d.tickfont as Obj).color
  for (const [k, v] of Object.entries(layout)) {
    if (/^[xy]axis\d*$/.test(k) && isObj(v)) {
      out[k] = {
        ...v,
        gridcolor: axis2d.gridcolor,
        zerolinecolor: axis2d.zerolinecolor,
        linecolor: axis2d.linecolor,
        color: textDim,
        tickfont: { ...(isObj(v.tickfont) ? v.tickfont : {}), color: textDim },
        title: isObj(v.title) ? { ...v.title, font: { ...(isObj(v.title.font) ? v.title.font : {}), color: textDim } } : v.title,
      }
    } else if (/^scene\d*$/.test(k) && isObj(v)) {
      const s: Obj = { ...v, bgcolor: clear }
      for (const a of ['xaxis', 'yaxis', 'zaxis']) {
        const ax = isObj(v[a]) ? (v[a] as Obj) : {}
        s[a] = {
          ...ax,
          gridcolor: axis3d.gridcolor,
          zerolinecolor: axis3d.zerolinecolor,
          linecolor: axis3d.linecolor,
          color: axis3d.color,
          tickfont: { ...(isObj(ax.tickfont) ? ax.tickfont : {}), color: axis3d.color },
          title: isObj(ax.title) ? { ...ax.title, font: { ...(isObj(ax.title.font) ? ax.title.font : {}), color: axis3d.color } } : ax.title,
        }
      }
      out[k] = s
    }
  }
  if (Array.isArray(layout.annotations)) {
    out.annotations = layout.annotations.map((a) => (isObj(a) ? { ...a, font: { ...(isObj(a.font) ? a.font : {}), color: textDim } } : a))
  }
  // Colour bars live on traces (trace.colorbar or trace.marker.colorbar).
  const bar = (cb: unknown) =>
    isObj(cb)
      ? { ...cb, tickfont: { ...(isObj(cb.tickfont) ? cb.tickfont : {}), color: textDim }, title: isObj(cb.title) ? { ...cb.title, font: { ...(isObj(cb.title.font) ? cb.title.font : {}), color: textDim } } : cb.title }
      : cb
  const outData = data.map((tr) => {
    if (!isObj(tr)) return tr
    const t: Obj = { ...tr }
    if (isObj(tr.line)) t.line = { ...tr.line, color: fix(tr.line.color) }
    if (isObj(tr.marker) && typeof tr.marker.color === 'string') t.marker = { ...tr.marker, color: fix(tr.marker.color) }
    if (isObj(tr.colorbar)) t.colorbar = bar(tr.colorbar)
    if (isObj(tr.marker) && isObj(tr.marker.colorbar)) t.marker = { ...(t.marker as Obj), colorbar: bar(tr.marker.colorbar) }
    return t
  })
  return { data: outData, layout: out }
}
