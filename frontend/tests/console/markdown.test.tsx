import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { renderMarkdown } from '../../src/views/console/markdown'

const md = (src: string) => render(<>{renderMarkdown(src)}</>)

afterEach(() => cleanup())

describe('markdown renderer', () => {
  test('escapes <script> so it is text, not an element', () => {
    const { container } = md('Hello <script>document.body.dataset.pwned = "yes"</script> world')
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<script>document.body.dataset.pwned = "yes"</script>')
    expect(document.body.dataset.pwned).toBeUndefined()
  })

  test('escapes raw HTML inside a fenced code block and inside a table cell', () => {
    const { container } = md('```\n<img src=x onerror="alert(1)">\n```\n\n| a |\n|---|\n| <script>x</script> |')
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">')
    expect(container.textContent).toContain('<script>x</script>')
  })

  test('renders a pipe table with header and body cells', () => {
    md('| Engine | CRPS |\n|---|---|\n| gbm | 0.031 |\n| garch | 0.029 |')
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Engine', 'CRPS'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['gbm', '0.031'],
      ['garch', '0.029'],
    ])
  })

  test('renders headings at levels 3 to 6 (never a second h1 or h2)', () => {
    md('# One\n\n## Two\n\n### Three')
    expect(screen.getByRole('heading', { level: 3, name: 'One' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 4, name: 'Two' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 5, name: 'Three' })).toBeInTheDocument()
  })

  test('renders bullet and numbered lists', () => {
    const { container } = md('- one\n- two\n\n1. first\n2. second')
    const ul = container.querySelector('ul')!
    const ol = container.querySelector('ol')!
    expect(within(ul).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['one', 'two'])
    expect(within(ol).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['first', 'second'])
  })

  test('renders bold, italic and inline code', () => {
    const { container } = md('This is **bold**, *soft* and `code()`.')
    expect(container.querySelector('strong')?.textContent).toBe('bold')
    expect(container.querySelector('em')?.textContent).toBe('soft')
    expect(container.querySelector('code')?.textContent).toBe('code()')
  })

  test('links are shown as text with no href', () => {
    const { container } = md('See [the docs](javascript:alert(1)).')
    expect(container.querySelector('a')).toBeNull()
    expect(container.textContent).toContain('[the docs](javascript:alert(1))')
  })

  test('joins wrapped paragraph lines and keeps a blank line as a break', () => {
    const { container } = md('first line\ncontinued\n\nsecond')
    const paras = container.querySelectorAll('p')
    expect(paras).toHaveLength(2)
    expect(paras[0].textContent).toBe('first line continued')
    expect(paras[1].textContent).toBe('second')
  })

  test('an unclosed fence runs to the end without throwing', () => {
    const { container } = md('```\nstill code')
    expect(container.querySelector('pre code')?.textContent).toBe('still code')
  })

  test('a lone pipe line that is not a table renders as a paragraph', () => {
    const { container } = md('| not a table')
    expect(container.querySelector('table')).toBeNull()
    expect(container.textContent).toContain('| not a table')
  })

  test('empty input renders nothing visible', () => {
    const { container } = md('   \n\n')
    expect(container.textContent).toBe('')
  })
})
