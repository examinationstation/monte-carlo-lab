import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { api } from '../../src/api/client'
import ConsoleView from '../../src/views/console/index'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('console plain words', () => {
  test('repository text loses underscores, letter hyphens, dashes and ISO dates at render time', async () => {
    vi.spyOn(api, 'console').mockResolvedValue({
      waves: [{ wave: 'Wave_6', status: 'done - 2026-11-22', gate: 'walk-forward gate' }],
      next_step: 'NEXT: w6-polish',
      reports: [
        {
          name: 'wave_6-report',
          modified: '2026-11-22T10:00:00+00:00',
          verdict: null,
          markdown: '# Wave_6 — notes\n\n- the n_paths flag on 2026-11-21\n\n```\nmax_paths = 3\n```',
        },
      ],
      clarifications: 'Use snake_case names.',
      lessons: '',
      decisions: 1,
    })
    const { container } = render(<ConsoleView />)
    await screen.findByTestId('report-body')
    expect(container.textContent ?? '').not.toMatch(/_|[–—]|\s-\s|[A-Za-z0-9]-[A-Za-z0-9]/)
    const body = screen.getByTestId('report-body')
    expect(body).toHaveTextContent('21 November 2026')
    expect(body).toHaveTextContent('the n paths flag')
    expect(body.querySelector('pre code')?.textContent).toBe('max paths = 3')
    expect(screen.getByText(/22 November 2026 at/)).toBeInTheDocument()
  })
})
