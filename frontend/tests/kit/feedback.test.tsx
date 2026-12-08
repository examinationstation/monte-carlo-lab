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

it('Button carries the press class', () => {
  render(<Button>Go</Button>)
  expect(screen.getByRole('button', { name: 'Go' }).className).toContain('press')
})

it('PageHeader renders one h1 and the Research only pill once', () => {
  render(<PageHeader title="Hello" question="Why?" />)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getAllByText('Research only')).toHaveLength(1)
})
