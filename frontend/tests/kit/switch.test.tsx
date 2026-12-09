import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { Switch } from '../../src/components'

afterEach(cleanup)

function Harness({ onChange }: { onChange?: (v: boolean) => void }) {
  const [on, setOn] = useState(true)
  return (
    <Switch
      label="Auto update"
      checked={on}
      onChange={(v) => {
        setOn(v)
        onChange?.(v)
      }}
      testId="auto-update"
    />
  )
}

test('role switch, named by its label, aria-checked follows the state, testId on the control', () => {
  const change = vi.fn()
  render(<Harness onChange={change} />)
  const sw = screen.getByRole('switch', { name: 'Auto update' })
  expect(sw).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByTestId('auto-update')).toBe(sw)
  fireEvent.click(sw)
  expect(change).toHaveBeenLastCalledWith(false)
  expect(sw).toHaveAttribute('aria-checked', 'false')
  fireEvent.click(sw)
  expect(change).toHaveBeenLastCalledWith(true)
})

test('it is a button, so Space and Enter toggle it natively and it is focusable', () => {
  render(<Harness />)
  const sw = screen.getByRole('switch')
  expect(sw.tagName).toBe('BUTTON')
  expect(sw).toHaveAttribute('type', 'button')
  sw.focus()
  expect(document.activeElement).toBe(sw)
})

test('disabled does not toggle', () => {
  const change = vi.fn()
  render(<Switch label="Locked" checked={false} onChange={change} disabled />)
  const sw = screen.getByRole('switch', { name: 'Locked' })
  expect(sw).toBeDisabled()
  fireEvent.click(sw)
  expect(change).not.toHaveBeenCalled()
})

test('on and off use different track colours from the tokens', () => {
  const { rerender } = render(<Switch label="X" checked={false} onChange={() => undefined} />)
  expect(screen.getByRole('switch').firstElementChild!.className).toContain('bg-surface-2')
  rerender(<Switch label="X" checked onChange={() => undefined} />)
  expect(screen.getByRole('switch').firstElementChild!.className).toContain('bg-accent')
})
