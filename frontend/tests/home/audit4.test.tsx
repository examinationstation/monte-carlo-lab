import { expect, test } from 'vitest'
import type { SimResult } from '../../src/api/client'
import { terrainInfo } from '../../src/views/home'

test('A4-7: the terrain info no longer claims the run was made when the page opened, says it can be a saved run, and shows the data date', () => {
  const r = { data: { last: '2026-11-25' }, horizon_days: 126, display_paths: new Array(500), n_paths: 2000, request: { seed: 42 } } as unknown as SimResult
  const t = terrainInfo(r)
  expect(t).not.toMatch(/made when this page opened/)
  expect(t).toMatch(/recent saved run/)
  expect(t).toMatch(/2026/)
  expect(t).not.toMatch(/[-–—]/)
  expect(terrainInfo(null)).not.toMatch(/made when this page opened/)
  expect(terrainInfo(null)).not.toMatch(/[-–—]/)
})
