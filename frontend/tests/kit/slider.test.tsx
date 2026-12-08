import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { SliderField, type SliderFieldProps } from '../../src/components'
import { nToPos, posToN } from '../../src/views/simulate/params'

afterEach(cleanup)

/** A controlled harness: the parent stores whatever onChange reports, like the stores do. */
function Harness({ initial = 50, onChange, onCommit, ...rest }: Partial<SliderFieldProps> & { initial?: number }) {
  const [v, setV] = useState<number | null>(initial)
  return (
    <SliderField
      label="Horizon"
      min={0}
      max={100}
      step={1}
      {...rest}
      value={v}
      onChange={(n) => {
        setV(n)
        onChange?.(n)
      }}
      onCommit={onCommit}
    />
  )
}

const slider = () => screen.getByRole('slider', { name: 'Horizon' })
const field = () => screen.getByRole('spinbutton', { name: 'Horizon' }) as HTMLInputElement

test('both the range and the number field are named by the one visible label', () => {
  render(<Harness />)
  expect(slider()).toBeInTheDocument()
  expect(field()).toBeInTheDocument()
  expect(screen.getAllByText('Horizon')).toHaveLength(1)
  expect(slider()).toHaveAttribute('aria-valuetext', '50')
})

test('the id goes to the number field and the test ids follow the contract', () => {
  render(<Harness id="cb-horizon" testId="slider-horizon" />)
  expect(field()).toHaveAttribute('id', 'cb-horizon')
  expect(screen.getByTestId('slider-horizon')).toBeInTheDocument()
  expect(screen.getByTestId('slider-horizon-range')).toBe(slider())
  expect(screen.getByTestId('slider-horizon-field')).toBe(field())
})

test('dragging: onChange is live, onCommit fires once on release, never before', () => {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  render(<Harness onChange={onChange} onCommit={onCommit} />)
  fireEvent.pointerDown(slider())
  fireEvent.change(slider(), { target: { value: '60' } })
  fireEvent.change(slider(), { target: { value: '70' } })
  expect(onChange.mock.calls).toEqual([[60], [70]])
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.pointerUp(slider())
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(70)
  fireEvent.pointerUp(slider())
  expect(onCommit).toHaveBeenCalledTimes(1)
})

test('a key step commits at once', () => {
  const onCommit = vi.fn()
  render(<Harness onCommit={onCommit} />)
  fireEvent.keyDown(slider(), { key: 'ArrowRight' })
  fireEvent.change(slider(), { target: { value: '51' } })
  fireEvent.keyUp(slider(), { key: 'ArrowRight' })
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(51)
})

test('no commit when the value is unchanged: press and release, drag back to the start, focus then blur, Enter on the same number', () => {
  const onCommit = vi.fn()
  render(<Harness onCommit={onCommit} />)
  fireEvent.pointerDown(slider())
  fireEvent.pointerUp(slider())
  fireEvent.pointerDown(slider())
  fireEvent.change(slider(), { target: { value: '80' } })
  fireEvent.change(slider(), { target: { value: '50' } })
  fireEvent.pointerUp(slider())
  fireEvent.focus(field())
  fireEvent.blur(field())
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '50' } })
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(onCommit).not.toHaveBeenCalled()
})

test('typing: onChange is live for in range numbers, Enter commits, a later blur does not commit twice', () => {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  render(<Harness onChange={onChange} onCommit={onCommit} />)
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '75' } })
  expect(onChange).toHaveBeenLastCalledWith(75)
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(onCommit).toHaveBeenCalledTimes(1)
  expect(onCommit).toHaveBeenCalledWith(75)
  fireEvent.blur(field())
  expect(onCommit).toHaveBeenCalledTimes(1)
})

test('blur commits a typed value', () => {
  const onCommit = vi.fn()
  render(<Harness onCommit={onCommit} />)
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '12' } })
  fireEvent.blur(field())
  expect(onCommit).toHaveBeenCalledWith(12)
})

test('empty input never commits, shows the error and keeps the last valid value', () => {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  render(<Harness onChange={onChange} onCommit={onCommit} />)
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '' } })
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a number.')
  expect(field()).toHaveAttribute('aria-invalid', 'true')
  fireEvent.keyDown(field(), { key: 'Enter' })
  fireEvent.blur(field())
  expect(onCommit).not.toHaveBeenCalled()
  expect(onChange).not.toHaveBeenCalled()
  expect(field().value).toBe('50')
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

test('non numeric input (a browser reports it as empty) never commits either', () => {
  const onCommit = vi.fn()
  render(<Harness onCommit={onCommit} />)
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: 'abc' } })
  fireEvent.blur(field())
  expect(onCommit).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toBeInTheDocument()
})

test('a parent error is shown and linked to the field', () => {
  render(<Harness error="Pick fewer days" />)
  expect(screen.getByRole('alert')).toHaveTextContent('Pick fewer days')
  expect(field().getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
})

test('out of range typing clamps on commit and shows the clamped value', () => {
  const onCommit = vi.fn()
  render(<Harness onCommit={onCommit} />)
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '500' } })
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(onCommit).toHaveBeenCalledWith(100)
  expect(field().value).toBe('100')
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '-9' } })
  fireEvent.blur(field())
  expect(onCommit).toHaveBeenLastCalledWith(0)
  expect(field().value).toBe('0')
})

test('the slider can be narrower than the field: sliderMin and sliderMax set the range, the field still accepts min to max', () => {
  const onCommit = vi.fn()
  render(<Harness min={1} max={2520} initial={252} sliderMin={21} sliderMax={2520} onCommit={onCommit} />)
  expect(slider()).toHaveAttribute('min', '21')
  expect(slider()).toHaveAttribute('max', '2520')
  fireEvent.focus(field())
  fireEvent.change(field(), { target: { value: '5' } })
  fireEvent.keyDown(field(), { key: 'Enter' })
  expect(onCommit).toHaveBeenCalledWith(5)
  expect(field().value).toBe('5')
})

test('a custom position mapping round trips: 10000 paths map to position and back to exactly 10000', () => {
  const onChange = vi.fn()
  const onCommit = vi.fn()
  render(
    <Harness min={1000} max={100000} step={1000} initial={1000} toPosition={nToPos} fromPosition={posToN} onChange={onChange} onCommit={onCommit} />,
  )
  expect(slider()).toHaveAttribute('min', '0')
  expect(slider()).toHaveAttribute('max', '1000')
  expect(posToN(nToPos(10000))).toBe(10000)
  fireEvent.pointerDown(slider())
  fireEvent.change(slider(), { target: { value: String(nToPos(10000)) } })
  expect(onChange).toHaveBeenLastCalledWith(10000)
  fireEvent.pointerUp(slider())
  expect(onCommit).toHaveBeenCalledWith(10000)
  // the readout of the position is the mapped value again
  expect(slider()).toHaveValue(String(nToPos(10000)))
  expect(field().value).toBe('10000')
})

test('log scale maps the position with log10 and back', () => {
  const onChange = vi.fn()
  render(<Harness min={1000} max={100000} step={1000} initial={1000} scale="log" onChange={onChange} />)
  expect(Number(slider().getAttribute('min'))).toBeCloseTo(3)
  expect(Number(slider().getAttribute('max'))).toBeCloseTo(5)
  fireEvent.change(slider(), { target: { value: '4' } })
  expect(onChange).toHaveBeenLastCalledWith(10000)
})

test('marks set and commit their value once; the active mark is pressed', () => {
  const onCommit = vi.fn()
  render(<Harness min={21} max={2520} initial={252} marks={[{ value: 252, label: '1Y' }, { value: 756, label: '3Y' }]} onCommit={onCommit} />)
  expect(screen.getByRole('button', { name: '1Y' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: '1Y' }))
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '3Y' }))
  expect(onCommit).toHaveBeenCalledWith(756)
  expect(field().value).toBe('756')
})

test('disabled disables both controls; unit and format show up', () => {
  render(<Harness disabled unit="days" format={(v) => `${v} days`} />)
  expect(slider()).toBeDisabled()
  expect(field()).toBeDisabled()
  expect(slider()).toHaveAttribute('aria-valuetext', '50 days')
  expect(screen.getByText('days')).toBeInTheDocument()
})

test('a null value shows an empty field and does not crash', () => {
  render(<SliderField label="Horizon" value={null} onChange={() => undefined} min={0} max={10} step={1} />)
  expect(field().value).toBe('')
})

test('the number field accepts a fitted value that is not on the step (native validation does not block submit)', () => {
  render(<Harness min={0} max={100} step={0.5} initial={10} />)
  fireEvent.change(field(), { target: { value: '14.9' } })
  expect(field().checkValidity()).toBe(true)
  expect(field()).toHaveAttribute('step', 'any')
})

test('the info button and range chips follow the label and the 32 px rule', () => {
  render(<Harness help="Explains it" marks={[{ value: 10, label: '1Y' }]} />)
  expect(screen.getByRole('button', { name: 'About Horizon' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '1Y' }).className).toContain('h-8')
})

test('Enter in the number field is consumed, but Ctrl+Enter and Meta+Enter are left alone for the global run shortcut', () => {
  render(<Harness />)
  expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(false)
  expect(fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true })).toBe(true)
  expect(fireEvent.keyDown(field(), { key: 'Enter', metaKey: true })).toBe(true)
})
