import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Backdrop, GROUP_PALETTE, HeroArt, paletteForGroup } from '../../src/components/backdrop'
import { GroupArt, PageHeader } from '../../src/components'
import { GROUP_INFO, VIEWS, VIEW_GROUPS } from '../../src/views/meta'

afterEach(cleanup)

// Wave 13: Backdrop, HeroArt and GroupArt are inert shims (13c deletes them). They keep their exports so older imports compile.

test('Backdrop renders nothing: no canvas, no animation loop', () => {
  const { container } = render(<Backdrop group="Simulate" />)
  expect(container.innerHTML).toBe('')
  expect(screen.queryByTestId('backdrop')).toBeNull()
})

test('HeroArt and GroupArt render nothing (no wash, no art)', () => {
  const a = render(<HeroArt seed="regime" />)
  expect(a.container.innerHTML).toBe('')
  const b = render(<GroupArt group="Predict" testId="mega-art" />)
  expect(b.container.innerHTML).toBe('')
  expect(screen.queryByTestId('hero-art')).toBeNull()
  expect(screen.queryByTestId('mega-art')).toBeNull()
})

test('the palette helpers keep their exports but groups no longer have hues (one neutral placeholder)', () => {
  for (const g of VIEW_GROUPS) expect(paletteForGroup(g)).toBe(GROUP_PALETTE[g])
  expect(paletteForGroup(undefined)).toBe(GROUP_PALETTE.Overview)
  expect(new Set(Object.values(GROUP_PALETTE)).size).toBe(1)
})

test('PageHeader is flat: eyebrow, h1, question and the advice chip, with no wash, scrim or art', () => {
  render(<PageHeader view="simulate" />)
  const header = screen.getByTestId('page-header')
  expect(header.querySelector('[data-testid="header-wash"]')).toBeNull()
  expect(header.querySelector('[data-testid="hero-scrim"]')).toBeNull()
  expect(header.querySelector('[data-testid="hero-art"]')).toBeNull()
  expect(header.className).not.toMatch(/glass|plate|overflow-hidden/)
  expect(screen.getByTestId('page-eyebrow')).toHaveTextContent('Simulate')
  expect(screen.getByRole('heading', { level: 1, name: 'Path Fan' })).toHaveClass('text-lg')
  expect(screen.getByText('Research only')).toBeInTheDocument()
})

test('every view question is at most 7 words, every blurb and group blurb at most 6 (Wave 11)', () => {
  const words = (t: string) => t.trim().split(/\s+/).length
  for (const v of VIEWS) {
    expect(words(v.question), `${v.id}: ${v.question}`).toBeLessThanOrEqual(7)
    expect(words(v.blurb), `${v.id}: ${v.blurb}`).toBeLessThanOrEqual(6)
    expect(v.question, v.id).not.toMatch(/\n/)
  }
  for (const g of VIEW_GROUPS) expect(words(GROUP_INFO[g].blurb), g).toBeLessThanOrEqual(6)
})
