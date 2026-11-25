import { expect, test } from 'vitest'
import { fullTokens, surfaceLighting } from '../../src/charts/plotTheme'
import { terrainFigure } from '../../src/charts/terrain/figure'
import { buildTerrain } from '../../src/charts/terrain/terrain'

const tokens = fullTokens({ mode: 'dark' } as never)

test('surfaceLighting returns the Wave 9 values: ambient .55, diffuse .7, specular .35, roughness .5, fresnel .2', () => {
  const { lighting, lightposition } = surfaceLighting(tokens)
  expect(lighting).toEqual({ ambient: 0.55, diffuse: 0.7, specular: 0.35, roughness: 0.5, fresnel: 0.2 })
  expect(Object.keys(lightposition).sort()).toEqual(['x', 'y', 'z'])
  for (const v of Object.values(lightposition)) expect(Number.isFinite(v)).toBe(true)
  expect(lightposition.z).toBeGreaterThan(0) // lit from above
  // takes no required argument, and is the same light in both themes
  expect(surfaceLighting()).toEqual(surfaceLighting({ ...tokens, mode: 'light' }))
})

test('the terrain surface is lit with surfaceLighting and projects contours onto the floor', () => {
  let s = 3
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  const paths = Array.from({ length: 80 }, () => {
    let p = 100
    return Array.from({ length: 41 }, (_, i) => (i === 0 ? 100 : (p *= 1 + (rnd() - 0.5) * 0.03)))
  })
  const t = buildTerrain(paths, { priceBins: 30, maxTimeBins: 20, startStep: 5 })!
  const fig = terrainFigure(t, tokens, { webgl: true })
  const surf = fig.data.find((d) => d.type === 'surface')
  expect(surf.lighting).toEqual(surfaceLighting(tokens).lighting)
  expect(surf.lightposition).toEqual(surfaceLighting(tokens).lightposition)
  expect(surf.contours.z.project.z).toBe(true)
  expect(surf.contours.z.show).toBe(true)
  // the heatmap fallback has no 3D lighting
  const flat = terrainFigure(t, tokens, { webgl: false })
  expect(flat.data[0].type).toBe('heatmap')
  expect(flat.data[0].lighting).toBeUndefined()
})
