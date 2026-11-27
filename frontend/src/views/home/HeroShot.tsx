import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../components/hooks'
import { useUiStore } from '../../state/uiStore'

/**
 * The Home "product shot": a glass orb that holds a miniature landscape, a faceted crystal and a small pearl, lit by a
 * studio softbox over a glossy floor with a mirrored reflection and a drifting caustic. Drawn in ONE small 2D canvas
 * (never WebGL). Decorative only: aria-hidden, no axes, numbers or labels. Static under reduced motion; at most 24 fps,
 * device pixel ratio capped at 1.5, paused while the tab is hidden or the shot is off screen. With no 2D context
 * (jsdom) it renders an empty box.
 */
export function HeroShot({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const light = useUiStore((s) => s.theme) === 'light'

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      ctx = null
    }
    if (!ctx || typeof ctx.createRadialGradient !== 'function' || typeof ctx.clearRect !== 'function') return
    const g = ctx
    let w = 1
    let h = 1
    let raf = 0
    let last = 0
    let visible = true
    let dead = false
    const size = () => {
      const r = canvas.getBoundingClientRect()
      w = Math.max(40, Math.floor(r.width || 400))
      h = Math.max(40, Math.floor(r.height || 300))
      const dpr = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1))
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const orb = (cx: number, cy: number, r: number, t: number) => {
      // body: translucent amber and rose glass, brighter at the rim (Fresnel)
      const body = g.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r)
      body.addColorStop(0, light ? 'rgba(255,240,222,0.95)' : 'rgba(110,80,170,0.55)')
      body.addColorStop(0.6, light ? 'rgba(255,200,150,0.75)' : 'rgba(60,40,120,0.6)')
      body.addColorStop(0.9, light ? 'rgba(255,150,120,0.85)' : 'rgba(255,140,110,0.5)')
      body.addColorStop(1, light ? 'rgba(255,255,255,0.95)' : 'rgba(255,230,200,0.85)')
      g.fillStyle = body
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.fill()
      // the landscape inside the orb: layered ridges (decorative, no data)
      g.save()
      g.beginPath()
      g.arc(cx, cy, r * 0.93, 0, Math.PI * 2)
      g.clip()
      for (let k = 0; k < 7; k++) {
        const f = k / 6
        const y0 = cy + r * (0.55 - f * 0.9)
        g.beginPath()
        g.moveTo(cx - r, cy + r)
        for (let i = 0; i <= 24; i++) {
          const x = cx - r + (i / 24) * r * 2
          const y = y0 - Math.sin(i * 0.55 + k * 1.7 + t * 0.35) * r * 0.1 * (1 - f * 0.4) - Math.sin(i * 1.3 + k) * r * 0.035
          g.lineTo(x, y)
        }
        g.lineTo(cx + r, cy + r)
        g.closePath()
        const hue = 14 + f * 300
        g.fillStyle = `hsla(${hue},85%,${light ? 58 - f * 12 : 52 + f * 6}%,${0.5 - f * 0.12})`
        g.fill()
        g.strokeStyle = `hsla(${hue},95%,${light ? 40 : 78}%,0.55)`
        g.lineWidth = 1.1
        g.stroke()
      }
      g.restore()
      // inner refraction: a darker, inverted crescent at the lower right
      g.save()
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.clip()
      const refr = g.createRadialGradient(cx + r * 0.35, cy + r * 0.4, r * 0.15, cx + r * 0.35, cy + r * 0.4, r * 0.9)
      refr.addColorStop(0, 'rgba(255,170,100,0.0)')
      refr.addColorStop(1, light ? 'rgba(120,50,30,0.28)' : 'rgba(0,0,0,0.5)')
      g.fillStyle = refr
      g.fillRect(cx - r, cy - r, r * 2, r * 2)
      // caustic bloom just inside the lower edge
      const bloom = g.createRadialGradient(cx + r * 0.18, cy + r * 0.78, 0, cx + r * 0.18, cy + r * 0.78, r * 0.55)
      bloom.addColorStop(0, 'rgba(255,220,170,0.7)')
      bloom.addColorStop(1, 'rgba(255,220,170,0)')
      g.fillStyle = bloom
      g.fillRect(cx - r, cy - r, r * 2, r * 2)
      g.restore()
      // rim light and the softbox highlight
      g.strokeStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(255,236,214,0.7)'
      g.lineWidth = 1.5
      g.beginPath()
      g.arc(cx, cy, r - 0.75, Math.PI * 1.05, Math.PI * 1.75)
      g.stroke()
      g.save()
      g.translate(cx - r * 0.38, cy - r * 0.46)
      g.rotate(-0.6)
      const hi = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.42)
      hi.addColorStop(0, 'rgba(255,255,255,0.95)')
      hi.addColorStop(1, 'rgba(255,255,255,0)')
      g.scale(1, 0.5)
      g.fillStyle = hi
      g.beginPath()
      g.arc(0, 0, r * 0.42, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }

    const crystal = (cx: number, base: number, r: number) => {
      // a faceted gem: a hexagonal bipyramid seen from the front
      const top = base - r * 2.1
      const mid = base - r * 1.05
      const pts: [number, number][] = [[cx, top], [cx + r * 0.9, mid - r * 0.3], [cx + r * 0.55, base], [cx - r * 0.55, base], [cx - r * 0.9, mid - r * 0.3]]
      const facets: [number, number, number, number, number, number, string][] = [
        [pts[0][0], pts[0][1], pts[1][0], pts[1][1], cx, mid, 'rgba(255,214,170,0.85)'],
        [pts[0][0], pts[0][1], pts[4][0], pts[4][1], cx, mid, 'rgba(255,255,255,0.8)'],
        [pts[1][0], pts[1][1], pts[2][0], pts[2][1], cx, mid, 'rgba(255,110,140,0.75)'],
        [pts[4][0], pts[4][1], pts[3][0], pts[3][1], cx, mid, 'rgba(190,150,255,0.7)'],
        [pts[2][0], pts[2][1], pts[3][0], pts[3][1], cx, mid, 'rgba(255,160,110,0.7)'],
      ]
      for (const [x1, y1, x2, y2, x3, y3, c] of facets) {
        g.beginPath()
        g.moveTo(x1, y1)
        g.lineTo(x2, y2)
        g.lineTo(x3, y3)
        g.closePath()
        g.fillStyle = c
        g.fill()
        g.strokeStyle = 'rgba(255,255,255,0.65)'
        g.lineWidth = 1
        g.stroke()
      }
    }

    const pearl = (cx: number, cy: number, r: number) => {
      const gr = g.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.05, cx, cy, r)
      gr.addColorStop(0, '#ffffff')
      gr.addColorStop(0.5, light ? '#ffe3cf' : '#e9d9ff')
      gr.addColorStop(1, light ? '#d99a7d' : '#7a62c9')
      g.fillStyle = gr
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.fill()
    }

    const scene = (cx: number, base: number, scale: number, t: number, bob: number) => {
      // draws every object standing on the floor line `base`; called twice (real, then mirrored)
      orb(cx, base - 100 * scale - bob, 100 * scale, t)
      crystal(cx + 150 * scale, base, 38 * scale)
      pearl(cx - 150 * scale, base - 26 * scale, 26 * scale)
    }

    const draw = (t: number) => {
      g.clearRect(0, 0, w, h)
      const floor = h * 0.72
      const scale = Math.min(w / 460, h / 300)
      const cx = w * 0.5
      const bob = Math.sin(t * 0.9) * 4 * scale
      // studio wall: a soft warm spot behind the orb
      const wall = g.createRadialGradient(cx, floor - 120 * scale, 10, cx, floor - 120 * scale, Math.max(w, h) * 0.7)
      wall.addColorStop(0, light ? 'rgba(255,236,210,0.95)' : 'rgba(150,100,200,0.45)')
      wall.addColorStop(0.6, light ? 'rgba(255,214,176,0.35)' : 'rgba(90,60,160,0.18)')
      wall.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = wall
      g.fillRect(0, 0, w, h)
      // glossy floor
      const fl = g.createLinearGradient(0, floor, 0, h)
      fl.addColorStop(0, light ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.1)')
      fl.addColorStop(1, light ? 'rgba(240,190,150,0.15)' : 'rgba(10,6,30,0.5)')
      g.fillStyle = fl
      g.fillRect(0, floor, w, h - floor)
      g.strokeStyle = light ? 'rgba(255,255,255,0.95)' : 'rgba(255,236,214,0.35)'
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(0, floor + 0.5)
      g.lineTo(w, floor + 0.5)
      g.stroke()
      // reflection: the same scene mirrored about the floor line, faded out
      g.save()
      g.beginPath()
      g.rect(0, floor, w, h - floor)
      g.clip()
      g.globalAlpha = light ? 0.32 : 0.4
      g.translate(0, floor * 2)
      g.scale(1, -1)
      scene(cx, floor, scale, t, -bob * 0)
      g.restore()
      const fade = g.createLinearGradient(0, floor, 0, h)
      fade.addColorStop(0, 'rgba(0,0,0,0)')
      fade.addColorStop(0.85, light ? 'rgba(251,243,234,0.95)' : 'rgba(11,10,31,0.85)')
      g.fillStyle = fade
      g.fillRect(0, floor, w, h - floor)
      // contact shadows
      for (const [dx, rx] of [[0, 92], [150, 40], [-150, 28]] as const) {
        const sh = g.createRadialGradient(cx + dx * scale, floor + 4, 0, cx + dx * scale, floor + 4, rx * scale)
        sh.addColorStop(0, light ? 'rgba(120,60,30,0.45)' : 'rgba(0,0,0,0.6)')
        sh.addColorStop(1, 'rgba(0,0,0,0)')
        g.save()
        g.translate(0, floor + 4)
        g.scale(1, 0.18)
        g.translate(0, -(floor + 4))
        g.fillStyle = sh
        g.beginPath()
        g.arc(cx + dx * scale, floor + 4, rx * scale, 0, Math.PI * 2)
        g.fill()
        g.restore()
      }
      // the drifting caustic: warm light focused through the glass onto the floor
      const cxs = cx + (70 + Math.sin(t * 0.5) * 12) * scale
      const cy = floor + 16 * scale
      const caus = g.createRadialGradient(cxs, cy, 0, cxs, cy, 90 * scale)
      caus.addColorStop(0, 'rgba(255,214,150,0.85)')
      caus.addColorStop(0.5, 'rgba(255,140,110,0.32)')
      caus.addColorStop(1, 'rgba(255,140,110,0)')
      g.save()
      g.globalCompositeOperation = light ? 'multiply' : 'lighter'
      g.translate(cxs, cy)
      g.scale(1, 0.22)
      g.translate(-cxs, -cy)
      g.fillStyle = caus
      g.beginPath()
      g.arc(cxs, cy, 90 * scale, 0, Math.PI * 2)
      g.fill()
      g.restore()
      scene(cx, floor, scale, t, bob)
    }

    const loop = (now: number) => {
      raf = 0
      if (dead) return
      if (!visible || document.hidden) return
      raf = requestAnimationFrame(loop)
      if (now - last < 1000 / 24) return
      last = now
      try {
        draw(now / 1000)
      } catch {
        dead = true
      }
    }
    const start = () => {
      if (reduced || dead || raf || !visible || document.hidden) return
      raf = requestAnimationFrame(loop)
    }
    size()
    try {
      draw(3)
    } catch {
      dead = true
    }
    const onResize = () => {
      size()
      try {
        draw(3)
      } catch {
        dead = true
      }
    }
    const onVis = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf)
        raf = 0
      } else start()
    }
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((es) => {
      visible = es.some((e) => e.isIntersecting)
      if (visible) start()
    })
    io?.observe(canvas)
    window.addEventListener('resize', onResize)
    document.addEventListener('visibilitychange', onVis)
    start()
    return () => {
      dead = true
      if (raf) cancelAnimationFrame(raf)
      io?.disconnect()
      window.removeEventListener('resize', onResize)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [reduced, light])

  return <canvas ref={ref} aria-hidden="true" data-testid="hero-shot" data-motion={reduced ? 'static' : 'animated'} className={`block size-full ${className}`} />
}
