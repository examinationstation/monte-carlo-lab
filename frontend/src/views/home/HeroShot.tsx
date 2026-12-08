import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../components/hooks'
import { useUiStore } from '../../state/uiStore'

/**
 * The Home "product shot", Wave 11: ONE glass orb holding a miniature landscape, standing on a glossy floor with its
 * mirrored reflection. Drawn in ONE small 2D canvas (never WebGL). Decorative only: aria-hidden, no axes, numbers or
 * labels. Static under reduced motion; at most 20 fps, device pixel ratio capped at 1.5, paused while the tab is hidden
 * or the shot is off screen. With no 2D context (jsdom) it renders an empty box.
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
      // body: translucent indigo glass, brighter at the rim (Fresnel)
      const body = g.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r)
      body.addColorStop(0, light ? 'rgba(238,240,255,0.95)' : 'rgba(120,122,255,0.4)')
      body.addColorStop(0.65, light ? 'rgba(199,203,255,0.75)' : 'rgba(54,56,140,0.55)')
      body.addColorStop(0.92, light ? 'rgba(160,150,250,0.85)' : 'rgba(150,130,255,0.45)')
      body.addColorStop(1, light ? 'rgba(255,255,255,0.95)' : 'rgba(225,225,255,0.8)')
      g.fillStyle = body
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.fill()
      // the landscape inside the orb: a few layered ridges (decorative, no data)
      g.save()
      g.beginPath()
      g.arc(cx, cy, r * 0.93, 0, Math.PI * 2)
      g.clip()
      for (let k = 0; k < 4; k++) {
        const f = k / 3
        const y0 = cy + r * (0.5 - f * 0.7)
        g.beginPath()
        g.moveTo(cx - r, cy + r)
        for (let i = 0; i <= 24; i++) {
          const x = cx - r + (i / 24) * r * 2
          const y = y0 - Math.sin(i * 0.55 + k * 1.7 + t * 0.3) * r * 0.1 * (1 - f * 0.4)
          g.lineTo(x, y)
        }
        g.lineTo(cx + r, cy + r)
        g.closePath()
        const hue = 235 + f * 55
        g.fillStyle = `hsla(${hue},80%,${light ? 60 - f * 10 : 55 + f * 6}%,${0.45 - f * 0.1})`
        g.fill()
        g.strokeStyle = `hsla(${hue},90%,${light ? 42 : 78}%,0.5)`
        g.lineWidth = 1
        g.stroke()
      }
      g.restore()
      // inner refraction: a darker crescent at the lower right
      g.save()
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.clip()
      const refr = g.createRadialGradient(cx + r * 0.35, cy + r * 0.4, r * 0.15, cx + r * 0.35, cy + r * 0.4, r * 0.9)
      refr.addColorStop(0, 'rgba(120,120,255,0)')
      refr.addColorStop(1, light ? 'rgba(60,50,150,0.22)' : 'rgba(0,0,0,0.45)')
      g.fillStyle = refr
      g.fillRect(cx - r, cy - r, r * 2, r * 2)
      g.restore()
      // rim light and the softbox highlight
      g.strokeStyle = light ? 'rgba(255,255,255,0.9)' : 'rgba(225,228,255,0.6)'
      g.lineWidth = 1.5
      g.beginPath()
      g.arc(cx, cy, r - 0.75, Math.PI * 1.05, Math.PI * 1.75)
      g.stroke()
      g.save()
      g.translate(cx - r * 0.38, cy - r * 0.46)
      g.rotate(-0.6)
      const hi = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.42)
      hi.addColorStop(0, 'rgba(255,255,255,0.9)')
      hi.addColorStop(1, 'rgba(255,255,255,0)')
      g.scale(1, 0.5)
      g.fillStyle = hi
      g.beginPath()
      g.arc(0, 0, r * 0.42, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }

    const draw = (t: number) => {
      g.clearRect(0, 0, w, h)
      const floor = h * 0.72
      const scale = Math.min(w / 360, h / 300)
      const cx = w * 0.5
      const bob = Math.sin(t * 0.8) * 3 * scale
      // studio wall: a soft indigo spot behind the orb
      const wall = g.createRadialGradient(cx, floor - 110 * scale, 10, cx, floor - 110 * scale, Math.max(w, h) * 0.65)
      wall.addColorStop(0, light ? 'rgba(210,214,255,0.8)' : 'rgba(110,112,240,0.28)')
      wall.addColorStop(0.6, light ? 'rgba(220,224,255,0.3)' : 'rgba(80,70,190,0.1)')
      wall.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = wall
      g.fillRect(0, 0, w, h)
      // glossy floor with a hairline horizon
      const fl = g.createLinearGradient(0, floor, 0, h)
      fl.addColorStop(0, light ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.08)')
      fl.addColorStop(1, light ? 'rgba(200,205,240,0.15)' : 'rgba(8,10,24,0.5)')
      // light theme: no grey floor slab (it read as a dirty band); the reflection is a faint indigo echo only
      if (!light) {
        g.fillStyle = fl
        g.fillRect(0, floor, w, h - floor)
      }
      g.strokeStyle = light ? 'rgba(110,112,220,0.28)' : 'rgba(225,228,255,0.25)'
      g.lineWidth = 1
      g.beginPath()
      g.moveTo(0, floor + 0.5)
      g.lineTo(w, floor + 0.5)
      g.stroke()
      // reflection: the orb mirrored about the floor line, faded out
      g.save()
      g.beginPath()
      g.rect(0, floor, w, h - floor)
      g.clip()
      g.globalAlpha = light ? 0.14 : 0.35
      g.translate(0, floor * 2)
      g.scale(1, -1)
      orb(cx, floor - 100 * scale, 100 * scale, t)
      g.restore()
      const fade = g.createLinearGradient(0, floor, 0, h)
      fade.addColorStop(0, 'rgba(0,0,0,0)')
      fade.addColorStop(0.85, light ? 'rgba(245,246,250,0.95)' : 'rgba(10,12,18,0.85)')
      if (!light) {
        g.fillStyle = fade
        g.fillRect(0, floor, w, h - floor)
      }
      // contact shadow
      const sh = g.createRadialGradient(cx, floor + 4, 0, cx, floor + 4, 92 * scale)
      sh.addColorStop(0, light ? 'rgba(50,50,120,0.4)' : 'rgba(0,0,0,0.55)')
      sh.addColorStop(1, 'rgba(0,0,0,0)')
      g.save()
      g.translate(0, floor + 4)
      g.scale(1, 0.18)
      g.translate(0, -(floor + 4))
      g.fillStyle = sh
      g.beginPath()
      g.arc(cx, floor + 4, 92 * scale, 0, Math.PI * 2)
      g.fill()
      g.restore()
      orb(cx, floor - 100 * scale - bob, 100 * scale, t)
    }

    const loop = (now: number) => {
      raf = 0
      if (dead) return
      if (!visible || document.hidden) return
      raf = requestAnimationFrame(loop)
      if (now - last < 1000 / 20) return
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
