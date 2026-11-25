import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import App from '../src/App'

afterEach(cleanup)

test('renders the persistent disclaimer footer', () => {
  render(<App />)
  expect(
    screen.getByText('Research and education tool. Not investment advice.'),
  ).toBeInTheDocument()
})

test('default view is the simulate command bar (lazy loaded)', async () => {
  window.location.hash = ''
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })).toBeInTheDocument()
})
