import { act, cleanup, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const cam = vi.hoisted(() => ({ setSceneCamera: vi.fn() }))
vi.mock('../../src/charts/usePlotly', async (orig) => ({ ...(await orig<typeof import('../../src/charts/usePlotly')>()), setSceneCamera: cam.setSceneCamera, isHiddenForGl: () => false }))

import { ORBIT_DEG_PER_S, ORBIT_FPS, orbitBlocked, rotateEye, useAutoOrbit, type OrbitGate } from '../../src/charts/terrain/useOrbit'

const open: OrbitGate = { userPaused: false, hovering: false, dragging: false, tabHidden: false, reduced: false }

test('rotateEye turns the camera about the vertical axis and keeps height and distance', () => {
  const e = { x: 1.35, y: 1.35, z: 0.85 }
  const r = rotateEye(e, Math.PI / 3)
  expect(r.z).toBe(0.85)
  expect(Math.hypot(r.x, r.y)).toBeCloseTo(Math.hypot(e.x, e.y), 10)
  expect(rotateEye(e, 0)).toEqual(e)
  const full = rotateEye(e, 2 * Math.PI)
  expect(full.x).toBeCloseTo(e.x, 10)
  expect(full.y).toBeCloseTo(e.y, 10)
})

test('the orbit is blocked by hover, drag, a hidden tab, reduced motion and the Pause button', () => {
  expect(orbitBlocked(open)).toBe(false)
  for (const k of ['userPaused', 'hovering', 'dragging', 'tabHidden', 'reduced'] as const) expect(orbitBlocked({ ...open, [k]: true }), k).toBe(true)
  expect(ORBIT_FPS).toBeLessThanOrEqual(10)
  expect(ORBIT_DEG_PER_S).toBeGreaterThan(0)
})

function Host({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const o = useAutoOrbit(ref, enabled)
  return (
    <div {...o.handlers} data-testid="host">
      <div ref={ref} data-testid="plot" />
      <button onClick={o.toggle}>{o.playing ? 'pause' : 'play'}</button>
    </div>
  )
}

/** Give the plot element what a drawn gl3d plot has (a scene in _fullLayout, a camera in layout). */
function drawn() {
  const el = screen.getByTestId('plot') as HTMLElement & Record<string, unknown>
  el._fullLayout = { scene: {} }
  el.layout = { scene: { camera: { eye: { x: 1.35, y: 1.35, z: 0.85 } } } }
}

beforeEach(() => {
  vi.useFakeTimers()
  cam.setSceneCamera.mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('orbit moves the camera at most 10 times a second, through setSceneCamera, and pauses on hover / drag / Pause', () => {
  render(<Host />)
  drawn()
  act(() => void vi.advanceTimersByTime(1000))
  const moving = cam.setSceneCamera.mock.calls.length
  expect(moving).toBeGreaterThan(0)
  expect(moving).toBeLessThanOrEqual(10)
  const first = cam.setSceneCamera.mock.calls[0][1] as { eye: { x: number; y: number } }
  const last = cam.setSceneCamera.mock.calls[moving - 1][1] as { eye: { x: number; y: number } }
  expect(last.eye.x).not.toBeCloseTo(first.eye.x, 6) // it turned

  // hover pauses
  const host = screen.getByTestId('host')
  cam.setSceneCamera.mockClear()
  act(() => {
    host.dispatchEvent(new Event('pointerover', { bubbles: true }))
    // React's onPointerEnter listens to pointerover
  })
  act(() => void vi.advanceTimersByTime(500))
  const afterHover = cam.setSceneCamera.mock.calls.length
  expect(afterHover).toBe(0)
  act(() => {
    host.dispatchEvent(new Event('pointerout', { bubbles: true }))
  })
  act(() => void vi.advanceTimersByTime(500))
  expect(cam.setSceneCamera.mock.calls.length).toBeGreaterThan(0)

  // the Pause button stops it
  cam.setSceneCamera.mockClear()
  act(() => screen.getByRole('button', { name: 'pause' }).click())
  act(() => void vi.advanceTimersByTime(1000))
  expect(cam.setSceneCamera).not.toHaveBeenCalled()
  act(() => screen.getByRole('button', { name: 'play' }).click())
  act(() => void vi.advanceTimersByTime(1000))
  expect(cam.setSceneCamera).toHaveBeenCalled()
})

test('orbit does nothing when the plot is not a drawn 3D scene, when disabled, or under reduced motion', () => {
  render(<Host />) // never "drawn": no _fullLayout.scene (2D fallback / not yet plotted)
  act(() => void vi.advanceTimersByTime(1000))
  expect(cam.setSceneCamera).not.toHaveBeenCalled()
  cleanup()

  render(<Host enabled={false} />)
  drawn()
  act(() => void vi.advanceTimersByTime(1000))
  expect(cam.setSceneCamera).not.toHaveBeenCalled()
  cleanup()

  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }))
  render(<Host />)
  drawn()
  act(() => void vi.advanceTimersByTime(1000))
  expect(cam.setSceneCamera).not.toHaveBeenCalled()
})
