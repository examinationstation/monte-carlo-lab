import { expect, test } from 'vitest'
import { liveEye } from '../../src/charts/terrain/useOrbit'

const el = (extra: object) => Object.assign(document.createElement('div'), extra) as Parameters<typeof liveEye>[0]

test('liveEye prefers the live scene camera (a drag does not update layout.scene.camera)', () => {
  const e = el({
    layout: { scene: { camera: { eye: { x: 1, y: 1, z: 1 } } } },
    _fullLayout: { scene: { _scene: { getCamera: () => ({ eye: { x: 2, y: -1, z: 0.5 } }) } } },
  })
  expect(liveEye(e)).toEqual({ x: 2, y: -1, z: 0.5 })
})

test('liveEye falls back to the layout when the scene has no live camera or it throws', () => {
  expect(liveEye(el({ layout: { scene: { camera: { eye: { x: 1, y: 2, z: 3 } } } } }))).toEqual({ x: 1, y: 2, z: 3 })
  const bad = el({
    layout: { scene: { camera: { eye: { x: 4, y: 5, z: 6 } } } },
    _fullLayout: { scene: { _scene: { getCamera: () => { throw new Error('gone') } } } },
  })
  expect(liveEye(bad)).toEqual({ x: 4, y: 5, z: 6 })
  expect(liveEye(el({}))).toBeUndefined()
})
