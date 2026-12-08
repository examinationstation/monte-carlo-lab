import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { api, ApiError, type ConsoleInfo } from '../../src/api/client'
import ConsoleView, { isWaveDone, waveProgress } from '../../src/views/console/index'

const INFO: ConsoleInfo = {
  waves: [
    { wave: 'Wave 1', status: 'DONE', gate: 'Backend verified' },
    { wave: 'Wave 4', status: 'done', gate: 'Verifier PASS' },
    { wave: 'Wave 5a', status: 'in progress', gate: 'Shell and API' },
  ],
  next_step: 'NEXT: w5-history-console, then the Playwright run',
  reports: [
    {
      name: 'wave4',
      modified: '2026-11-22T10:00:00+00:00',
      verdict: 'PASS: all gates green',
      markdown: '# Wave 4 report\n\n**PASS** on the fast loop.\n\n| Check | Result |\n|---|---|\n| pytest | 412 passed |\n| tsc | clean |',
    },
    {
      name: 'wave3',
      modified: '2026-11-10T10:00:00+00:00',
      verdict: 'FAIL: one gate open',
      markdown: '# Wave 3 report\n\n- FAIL: lint\n- note with `code`',
    },
  ],
  clarifications: '## Clarified\n\n- Use UTC everywhere.',
  lessons: '- Compact at 60 percent.',
  decisions: 42,
}

let getSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  getSpy = vi.spyOn(api, 'console').mockResolvedValue(INFO)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('console', () => {
  test('shows the wave table, progress strip, next step and decisions count', async () => {
    render(<ConsoleView />)
    const table = await screen.findByRole('table', { name: 'Wave status from the project plan' })
    expect(within(table).getByText('Wave 5a')).toBeInTheDocument()
    expect(within(table).getByText('Verifier PASS')).toBeInTheDocument()
    expect(screen.getByTestId('wave-progress')).toHaveTextContent('2 of 3 waves done')
    expect(screen.getByRole('img', { name: '2 of 3 waves done' })).toBeInTheDocument()
    expect(screen.getByText(/NEXT: w5 history console/)).toBeInTheDocument()
    expect(screen.getByTestId('decisions-count')).toHaveTextContent('42')
  })

  test('says it is a view of the project documents that cannot be edited, in an info tip', async () => {
    render(<ConsoleView />)
    await screen.findByTestId('wave-progress')
    expect(screen.getByText(/view of the project documents that you cannot edit/)).not.toBeVisible() // tooltip text, hidden until hover
    expect(screen.getByRole('button', { name: 'About this page' })).toBeInTheDocument()
  })

  test('the summary shows waves and verdicts; the long texts sit in collapsed disclosures', async () => {
    render(<ConsoleView />)
    await screen.findByTestId('wave-progress')
    const table = screen.getByRole('table', { name: 'Wave status from the project plan' })
    expect(table.closest('details')).toBeNull() // the wave table is the summary, always visible
    const rows = within(table).getAllByTestId('wave-row')
    expect(rows).toHaveLength(3)
    expect(rows[0]).toHaveAttribute('title', expect.stringContaining('Backend verified'))
    expect(within(rows[2]).getByText('In progress')).toBeInTheDocument()
    const body = screen.getByTestId('report-body')
    expect(body.closest('details')).not.toHaveAttribute('open')
    fireEvent.click(within(screen.getByRole('list', { name: 'Report list' })).getByRole('button', { name: /wave3/ }))
    expect(screen.getByTestId('report-body').closest('details')).toHaveAttribute('open')
  })

  test('lists reports newest first and shows the first one rendered as markdown', async () => {
    render(<ConsoleView />)
    const list = await screen.findByRole('list', { name: 'Report list' })
    const names = within(list).getAllByRole('button').map((b) => b.textContent)
    expect(names[0]).toContain('wave4')
    expect(names[1]).toContain('wave3')

    const body = screen.getByTestId('report-body')
    expect(within(body).getByRole('heading', { name: 'Wave 4 report' })).toBeInTheDocument()
    expect(within(body).getByRole('table')).toBeInTheDocument()
    expect(within(body).getByText('412 passed')).toBeInTheDocument()
  })

  test('selecting a report renders that report', async () => {
    render(<ConsoleView />)
    const list = await screen.findByRole('list', { name: 'Report list' })
    fireEvent.click(within(list).getByRole('button', { name: /wave3/ }))
    const body = screen.getByTestId('report-body')
    expect(within(body).getByRole('heading', { name: 'Wave 3 report' })).toBeInTheDocument()
    expect(within(body).getByText('lint', { exact: false })).toBeInTheDocument()
  })

  test('verdict badges carry text as well as colour', async () => {
    render(<ConsoleView />)
    const list = await screen.findByRole('list', { name: 'Report list' })
    expect(within(list).getByText('PASS')).toBeInTheDocument()
    expect(within(list).getByText('FAIL')).toBeInTheDocument()
  })

  test('clarifications and lessons are collapsible markdown panels', async () => {
    render(<ConsoleView />)
    await screen.findByRole('table', { name: 'Wave status from the project plan' })
    const clar = screen.getByRole('group', { name: 'Clarifications' })
    expect(clar.tagName).toBe('DETAILS')
    expect(clar).not.toHaveAttribute('open')
    expect(within(clar).getByText('Use UTC everywhere.')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Lessons' })).getByText(/Compact at 60/)).toBeInTheDocument()
  })

  test('empty state when there are no docs at all', async () => {
    getSpy.mockResolvedValue({ waves: [], next_step: null, reports: [], clarifications: '', lessons: '', decisions: 0 })
    render(<ConsoleView />)
    expect(await screen.findByText('No project documents found')).toBeInTheDocument()
  })

  test('no NEXT line and no reports are reported honestly', async () => {
    getSpy.mockResolvedValue({ ...INFO, next_step: null, reports: [] })
    render(<ConsoleView />)
    expect(await screen.findByText('No next step is written in the project plan yet.')).toBeInTheDocument()
    expect(screen.getByText('No verifier reports yet.')).toBeInTheDocument()
  })

  test('error state shows the API detail', async () => {
    getSpy.mockRejectedValue(new ApiError(500, 'docs unreadable'))
    render(<ConsoleView />)
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('docs unreadable')).toBeInTheDocument()
  })

  test('loading skeleton shows first', () => {
    getSpy.mockReturnValue(new Promise(() => {}))
    render(<ConsoleView />)
    expect(screen.getByRole('status', { name: 'Loading console' })).toBeInTheDocument()
  })

  test('a report containing a script tag is shown as text, never run', async () => {
    getSpy.mockResolvedValue({
      ...INFO,
      reports: [{ name: 'evil', modified: '2026-11-23T00:00:00+00:00', verdict: null, markdown: '# Hi\n\n<script>window.__pwned = 1</script>' }],
    })
    render(<ConsoleView />)
    const body = await screen.findByTestId('report-body')
    expect(body.querySelector('script')).toBeNull()
    expect(within(body).getByText('<script>window. pwned = 1</script>')).toBeInTheDocument()
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined()
  })
})

describe('wave helpers', () => {
  test('log continuation rows are not counted as waves', () => {
    const waves = [
      { wave: '1', status: 'done', gate: 'g' },
      { wave: '2', status: 'done', gate: 'g' },
      { wave: '2 (log)', status: 'done', gate: 'g' },
      { wave: '3 (log)', status: 'done', gate: 'g' },
      { wave: '3', status: 'in progress', gate: 'g' },
    ]
    expect(waveProgress(waves)).toEqual({ done: 2, total: 3 })
  })

  test('the console shows log rows de-emphasised and the count excludes them', async () => {
    getSpy.mockResolvedValue({
      ...INFO,
      waves: [
        { wave: '1', status: 'done', gate: 'g' },
        { wave: '2', status: 'in progress', gate: 'g' },
        { wave: '2 (log)', status: 'done', gate: 'g' },
      ],
    })
    render(<ConsoleView />)
    await screen.findByRole('table', { name: 'Wave status from the project plan' })
    expect(screen.getByTestId('wave-progress')).toHaveTextContent('1 of 2 waves done')
    const log = screen.getByTestId('log-row')
    expect(log).toHaveTextContent('2 (log)')
    expect(log.style.opacity).toBe('')
    expect(log.className).toContain('text-ink-2')
    expect(screen.getAllByTestId('wave-row')).toHaveLength(2)
  })

  test('done detection respects negation', () => {
    expect(isWaveDone('done')).toBe(true)
    expect(isWaveDone('PASS')).toBe(true)
    expect(isWaveDone('not done')).toBe(false)
    expect(isWaveDone('in progress')).toBe(false)
    expect(waveProgress(INFO.waves)).toEqual({ done: 2, total: 3 })
  })
})

describe('console sections', () => {
  test('wraps its blocks in registered sections', async () => {
    const { container } = render(<ConsoleView />)
    await screen.findByTestId('wave-progress')
    for (const id of ['overview', 'waves', 'reports', 'notes']) {
      expect(container.querySelector(`section[data-section="${id}"]`)).not.toBeNull()
    }
  })
})

describe('audit A6-4 verdict word', () => {
  test('reads the Verdict line and whole words only', async () => {
    const { verdictWord } = await import('../../src/views/console/index')
    expect(verdictWord('# R\n\n**Verdict: PASS**\n| a | FAIL |', null)).toBe('PASS')
    expect(verdictWord('Verdict: **FAIL**', 'PASS')).toBe('FAIL')
    expect(verdictWord('', '| 1a | pytest | PASS | 106 tests, no failures |')).toBe('PASS')
    expect(verdictWord('no verdict line', 'nothing')).toBeNull()
  })
})
