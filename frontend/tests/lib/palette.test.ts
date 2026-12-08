import { afterEach, beforeEach, expect, test } from 'vitest'
import { DEFAULT_PALETTE, PALETTES, PALETTE_KEY, applyPalette, initPalette, isPaletteId, readPalette } from '../../src/lib/palette'

const root = document.documentElement
const loc = (search = '', hash = '') => ({ search, hash })

beforeEach(() => {
  localStorage.clear()
  root.removeAttribute('data-palette')
})
afterEach(() => {
  localStorage.clear()
  root.removeAttribute('data-palette')
  window.history.replaceState(null, '', '/')
})

test('the palettes are ledger, linen and harbor, and ledger is the default', () => {
  expect([...PALETTES]).toEqual(['ledger', 'linen', 'harbor'])
  expect(DEFAULT_PALETTE).toBe('ledger')
  expect(PALETTE_KEY).toBe('omega-palette')
})

test('isPaletteId accepts the three ids only', () => {
  for (const id of PALETTES) expect(isPaletteId(id)).toBe(true)
  for (const v of ['', 'Linen', 'dark', 'purple', null, undefined, 3, {}]) expect(isPaletteId(v)).toBe(false)
})

test('readPalette: nothing set gives the default', () => {
  expect(readPalette(loc())).toBe('ledger')
})

test('readPalette: the query string wins over the hash query and storage', () => {
  localStorage.setItem(PALETTE_KEY, 'linen')
  expect(readPalette(loc('?palette=harbor', '#/simulate?palette=linen'))).toBe('harbor')
})

test('readPalette: the hash query wins over storage, and works beside other keys', () => {
  localStorage.setItem(PALETTE_KEY, 'linen')
  expect(readPalette(loc('', '#/simulate?s=SPY&palette=harbor&h=252'))).toBe('harbor')
  expect(readPalette(loc('', '#/welcome?palette=ledger'))).toBe('ledger')
})

test('readPalette: storage is used when the URL has nothing, and invalid values are skipped in order', () => {
  localStorage.setItem(PALETTE_KEY, 'harbor')
  expect(readPalette(loc())).toBe('harbor')
  expect(readPalette(loc('?palette=nope', '#/simulate?palette=also-nope'))).toBe('harbor')
  expect(readPalette(loc('?palette=nope', '#/simulate?palette=linen'))).toBe('linen')
  localStorage.setItem(PALETTE_KEY, 'bogus')
  expect(readPalette(loc())).toBe('ledger')
})

test('readPalette ignores a hash without a query and a query key that only looks similar', () => {
  expect(readPalette(loc('?palettes=linen', '#/simulate'))).toBe('ledger')
  expect(readPalette(loc('', '#palette=linen'))).toBe('ledger')
})

test('applyPalette sets data-palette for linen and harbor, removes it for ledger, and persists each choice', () => {
  applyPalette('linen')
  expect(root.getAttribute('data-palette')).toBe('linen')
  expect(localStorage.getItem(PALETTE_KEY)).toBe('linen')
  applyPalette('harbor')
  expect(root.getAttribute('data-palette')).toBe('harbor')
  expect(localStorage.getItem(PALETTE_KEY)).toBe('harbor')
  applyPalette('ledger')
  expect(root.hasAttribute('data-palette')).toBe(false)
  expect(localStorage.getItem(PALETTE_KEY)).toBe('ledger')
})

test('initPalette reads the URL, applies it and persists the override for the next visit', () => {
  window.history.replaceState(null, '', '/?palette=harbor')
  expect(initPalette()).toBe('harbor')
  expect(root.getAttribute('data-palette')).toBe('harbor')
  expect(localStorage.getItem(PALETTE_KEY)).toBe('harbor')
  window.history.replaceState(null, '', '/')
  expect(initPalette()).toBe('harbor') // from storage
})

test('initPalette with nothing set leaves the attribute absent', () => {
  expect(initPalette()).toBe('ledger')
  expect(root.hasAttribute('data-palette')).toBe(false)
})
