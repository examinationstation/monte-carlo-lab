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

test('default view is Home (lazy loaded); the simulate command bar is one click away', async () => {
  window.location.hash = ''
  render(<App />)
  expect(await screen.findByTestId('home-root', {}, { timeout: 15000 })).toBeInTheDocument()
  expect(document.querySelector('[data-view]')?.getAttribute('data-view')).toBe('home')
})

test('#/simulate still opens the command bar', async () => {
  window.location.hash = '#/simulate'
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Run' }, { timeout: 15000 })).toBeInTheDocument()
})
