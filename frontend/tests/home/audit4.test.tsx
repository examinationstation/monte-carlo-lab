import { expect, test } from 'vitest'
import type { SimResult } from '../../src/api/client'
import { heroNote } from '../../src/views/home'

test('A4-7: the hero copy no longer claims the run was made when the page opened, says it can be a saved run, and shows the data date', () => {
  const r = { data: { last: '2026-11-25' } } as unknown as SimResult
  const t = heroNote(r)
  expect(t).not.toMatch(/made when this page opened/)
  expect(t).toMatch(/recent saved run/)
  expect(t).toMatch(/2026/)
  expect(t).not.toMatch(/[-–—]/)
  expect(heroNote(null)).not.toMatch(/made when this page opened/)
})
