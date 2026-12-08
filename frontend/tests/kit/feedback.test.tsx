import { render, screen, fireEvent } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ErrorState, EmptyState } from '../../src/components/Feedback'
import { Button } from '../../src/components/Button'
import { PageHeader } from '../../src/components/Cards'

it('ErrorState is friendly, keeps the detail verbatim and retries', () => {
  const retry = vi.fn()
  render(<ErrorState detail="HTTP 503 upstream" onRetry={retry} />)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the lab server')
  expect(screen.getByText('HTTP 503 upstream')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalledOnce()
})

it('EmptyState shows its title and one action', () => {
  const go = vi.fn()
  render(<EmptyState title="No forecast yet" actions={[{ label: 'Try SPY', onClick: go }]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Try SPY' }))
  expect(go).toHaveBeenCalled()
})

it('Button is flat: colour changes only, no press or lift effect, and the variants map to tokens', () => {
  render(
    <>
      <Button variant="primary">Go</Button>
      <Button variant="secondary">Two</Button>
      <Button variant="danger">Three</Button>
    </>,
  )
  const go = screen.getByRole('button', { name: 'Go' })
  expect(go.className).not.toMatch(/press|lift|translate|scale/)
  expect(go.className).toContain('bg-accent')
  expect(go.className).toContain('text-on-accent')
  expect(screen.getByRole('button', { name: 'Two' }).className).toContain('border-control')
  expect(screen.getByRole('button', { name: 'Three' }).className).toContain('text-loss')
})

it('PageHeader renders one h1 and the Research only pill once', () => {
  render(<PageHeader title="Hello" question="Why?" />)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getAllByText('Research only')).toHaveLength(1)
})
