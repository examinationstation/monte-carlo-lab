import { GROUP_PALETTE, lerpPalette, paletteDistance, rgba, type Palette } from './hues'
import { mulberry32 } from './noise'

/** Hard limits from the brief: at most 30 frames per second and a device pixel ratio of at most 1.5. */
export const MAX_FPS = 30
export const MAX_DPR = 1.5

export interface Inputs {
  /** Window scroll in px. */
  scrollY: number
  /** Pointer position, 0..1 of the viewport. */
  px: number
  py: number
}

interface Star {
  x: number
  y: number
  z: number
  s: number
  ph: number
}

const STAR_COUNT = 36 // a very sparse starfield (dark theme only)

/**
 * The decorative 2D canvas scene: one slow, dim gradient glow (soft colour blobs drawn small and scaled up, so they are
 * blurred for free) and a very sparse starfield with a little parallax (dark theme only). No contour lines, no aurora
 * ribbons, no axes, labels or numbers. The engine only draws; the React wrapper owns timing (fps cap, visibility,
 * reduced motion).
 */
export class BackdropEngine {
  private w = 1
  private h = 1
  private dpr = 1
  private aur: HTMLCanvasElement | null = null
  private aurCtx: CanvasRenderingContext2D | null = null
  private stars: Star[]
  private cur: Palette = GROUP_PALETTE.Overview
  private target: Palette = GROUP_PALETTE.Overview
  private light = false
  /** Frames drawn (for tests). */
  frames = 0

  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D

  constructor(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, seed = 20260101) {
    this.canvas = canvas
    this.ctx = ctx
    const r = mulberry32(seed)
    this.stars = Array.from({ length: STAR_COUNT }, () => ({ x: r(), y: r(), z: 0.15 + r() * 0.85, s: 0.6 + r() * 1.3, ph: r() * 6.28 }))
  }

  /** Match the canvas to the viewport (DPR capped at 1.5). */
  resize(cssW: number, cssH: number, devicePixelRatio = 1) {
    this.w = Math.max(1, Math.floor(cssW))
    this.h = Math.max(1, Math.floor(cssH))
    this.dpr = Math.min(MAX_DPR, Math.max(1, devicePixelRatio || 1))
    this.canvas.width = Math.floor(this.w * this.dpr)
    this.canvas.height = Math.floor(this.h * this.dpr)
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const aw = Math.max(8, Math.ceil(this.w / 8))
    const ah = Math.max(8, Math.ceil(this.h / 8))
    if (!this.aur) {
      try {
        this.aur = this.canvas.ownerDocument.createElement('canvas')
        this.aurCtx = this.aur.getContext('2d')
      } catch {
        this.aurCtx = null
      }
    }
    if (this.aur && this.aurCtx) {
      this.aur.width = aw
      this.aur.height = ah
    }
  }

  /** Choose the palette to ease toward (`snap` jumps there at once) and the theme. */
  setTarget(p: Palette, light: boolean, snap = false) {
    this.target = p
    this.light = light
    if (snap) this.cur = p
  }

  /** The palette currently on screen (eases toward the target). */
  get palette(): Palette {
    return this.cur
  }
  get converged(): boolean {
    return paletteDistance(this.cur, this.target) < 0.5
  }

  /** Draw one frame at time `t` seconds; `dt` seconds since the last frame eases the hue. */
  frame(t: number, dt: number, inp: Inputs) {
    if (!this.converged) this.cur = lerpPalette(this.cur, this.target, 1 - Math.exp(-Math.max(0, dt) * 2.4))
    const { ctx, w, h } = this
    ctx.clearRect(0, 0, w, h)
    this.drawGlow(t, inp)
    this.drawStars(t, inp)
    this.frames++
  }

  private drawGlow(t: number, inp: Inputs) {
    const { ctx, w, h } = this
    // Quiet by design: a dim glow, weaker still on narrow screens (panels fill them) and in the light theme.
    const strength = (this.light ? 0.2 : 0.3) * (w < 640 ? 0.6 : w < 1100 ? 0.85 : 1)
    const off = this.aur && this.aurCtx ? this.aurCtx : null
    const tw = off ? this.aur!.width : w
    const th = off ? this.aur!.height : h
    const g = off ?? ctx
    if (off) off.clearRect(0, 0, tw, th)
    g.save()
    g.globalCompositeOperation = this.light ? 'source-over' : 'lighter'
    const N = 7
    for (let k = 0; k < 3; k++) {
      const c = this.cur[k]
      const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255
      const lumDim = Math.min(1, Math.max(0.5, 1.2 - lum * 0.9))
      const base = th * (0.2 + 0.2 * k) - inp.scrollY * 0.02 * (k + 1) * (th / h)
      const amp = th * (0.1 + 0.03 * k)
      const rad = th * (0.3 + 0.04 * k)
      for (let i = 0; i < N; i++) {
        const f = i / (N - 1)
        const x = f * tw + (inp.px - 0.5) * 18 * (k + 1) * (tw / w)
        const y = base + Math.sin(f * 5.2 + t * (0.1 + 0.03 * k) + k * 2.1) * amp + Math.sin(f * 11 + t * 0.07 + k) * amp * 0.28
        const a = (0.22 + 0.05 * Math.sin(t * 0.09 + i * 0.7 + k)) * strength * lumDim
        const grad = g.createRadialGradient(x, y, 0, x, y, rad)
        grad.addColorStop(0, rgba(c, a))
        grad.addColorStop(1, rgba(c, 0))
        g.fillStyle = grad
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      }
    }
    g.restore()
    if (off) {
      ctx.save()
      ctx.imageSmoothingEnabled = true
      ctx.globalAlpha = 0.9
      ctx.drawImage(this.aur!, 0, 0, w, h)
      ctx.restore()
    }
  }

  private drawStars(t: number, inp: Inputs) {
    const { ctx, w, h } = this
    if (this.light) return // no stars on the porcelain ground
    ctx.save()
    for (const s of this.stars) {
      const x = (((s.x * w - (inp.px - 0.5) * 36 * s.z) % w) + w) % w
      const y = (((s.y * h - inp.scrollY * 0.12 * s.z - (inp.py - 0.5) * 22 * s.z) % h) + h) % h
      const tw = 0.55 + 0.45 * Math.sin(t * (0.6 + s.z) + s.ph)
      const a = 0.5 * s.z * tw
      ctx.fillStyle = `rgba(214,220,255,${a.toFixed(3)})`
      const sz = s.s * (0.6 + s.z * 0.6)
      ctx.fillRect(x, y, sz, sz)
    }
    ctx.restore()
  }
}
