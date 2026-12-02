import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import {
  Badge, Button, ChartCard, Chip, ControlCard, EmptyState, Field, FormSection, IconButton, InfoTip, JobProgress, PageHeader, SampleBadge,
  SelectField, StatGrid, StatTile, SymbolPicker, TextField, Tooltip, matchScore, type ChartMode,
} from '../../src/components'
import { Camera } from 'lucide-react'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('StatTile: a number shows as given, 0 stays 0, null/NaN reads n/a titled undefined', () => {
  render(
    <StatGrid>
      <StatTile label="Median" value={102.5} unit="USD" tone="up" help="Half above, half below." />
      <StatTile label="Trades" value={0} />
      <StatTile label="Sharpe" value={null} />
      <StatTile label="NaN" value={Number.NaN} />
      <StatTile label="Formatted" value={0.123} format={(v) => `${(v * 100).toFixed(1)}%`} />
    </StatGrid>,
  )
  const tiles = screen.getAllByTestId('stat-tile')
  expect(tiles[0]).toHaveTextContent('102.5')
  expect(tiles[0]).toHaveTextContent('USD')
  expect(tiles[1]).toHaveTextContent('0')
  expect(tiles[1]).not.toHaveTextContent('Not available')
  expect(tiles[2]).toHaveTextContent('Not available')
  expect(tiles[2].querySelector('[title="undefined"]')).not.toBeNull()
  expect(tiles[3]).toHaveTextContent('Not available')
  for (const t of tiles) expect(t.textContent).not.toMatch(/[\u2013\u2014]/)
  expect(tiles[0].querySelector('.coin')).toBeNull() // no icon given, no coin
  expect(tiles[4]).toHaveTextContent('12.3%')
})

test('InfoTip: focus shows the explanation, linked by aria-describedby; blur and Escape hide it', () => {
  render(<InfoTip text="VaR is the loss you would not expect to exceed on 95 of 100 days." />)
  const btn = screen.getByRole('button', { name: 'More information' })
  const tip = screen.getByRole('tooltip', { hidden: true })
  expect(btn).toHaveAttribute('aria-describedby', tip.id)
  expect(tip).toHaveStyle({ visibility: 'hidden' })
  fireEvent.focus(btn)
  expect(tip).toHaveStyle({ visibility: 'visible' })
  expect(tip).toHaveTextContent('VaR is the loss')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(tip).toHaveStyle({ visibility: 'hidden' })
  fireEvent.mouseEnter(btn.parentElement!)
  expect(tip).toHaveStyle({ visibility: 'visible' })
  fireEvent.mouseLeave(btn.parentElement!)
  expect(tip).toHaveStyle({ visibility: 'hidden' })
})

test('IconButton has an aria-label and a tooltip; Tooltip wraps any focusable', () => {
  const click = vi.fn()
  render(
    <>
      <IconButton icon={Camera} label="Take photo" onClick={click} />
      <Tooltip content="Extra">
        <Button>Go</Button>
      </Tooltip>
    </>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Take photo' }))
  expect(click).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Go' })).toHaveAttribute('aria-describedby')
})

test('PageHeader takes icon, title and question from the registry and always carries the advice chip', () => {
  render(<PageHeader view="forecast" chips={<SampleBadge />} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Forecast Lab' })).toBeInTheDocument()
  expect(screen.getByText(/beat a naive baseline/)).toBeInTheDocument()
  expect(screen.getByText('Research only')).toBeInTheDocument()
  expect(screen.getByText('Research only').closest('[title]')).toHaveAttribute('title', expect.stringMatching(/not investment advice/i))
  expect(screen.getByText('SAMPLE')).toBeInTheDocument()
  cleanup()
  render(<PageHeader title="Custom" question="Q?" />)
  expect(screen.getByRole('heading', { name: 'Custom' })).toBeInTheDocument()
})

test('ControlCard with onSubmit is a form: submitting runs it once; FormSection is a labelled group', () => {
  const run = vi.fn()
  render(
    <ControlCard title="Settings" onSubmit={run} actions={<Button type="submit" variant="primary">Run it</Button>}>
      <FormSection title="Data" help="Where prices come from">
        <TextField label="Start" defaultValue="2020-01-01" />
        <SelectField label="Source" defaultValue="auto">
          <option value="auto">auto</option>
        </SelectField>
      </FormSection>
    </ControlCard>,
  )
  const form = screen.getByRole('form', { name: 'Settings' })
  expect(within(form).getByRole('group', { name: 'Data' })).toBeInTheDocument()
  fireEvent.submit(form)
  expect(run).toHaveBeenCalledTimes(1)
  // Enter in a field submits through the form (implicit submission is the browser's job; the button is type=submit)
  expect(screen.getByRole('button', { name: 'Run it' })).toHaveAttribute('type', 'submit')
  expect(screen.getByLabelText('Start')).toHaveValue('2020-01-01')
})

test('Field links the label, shows an error with role=alert and marks the control invalid', () => {
  render(<Field label="Seed" error="Must be positive">{(p) => <input className="field" {...p} />}</Field>)
  const input = screen.getByLabelText('Seed')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByRole('alert')).toHaveTextContent('Must be positive')
  expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id)
})

test('EmptyState: icon, text and quick-start buttons', () => {
  const a = vi.fn()
  const b = vi.fn()
  render(<EmptyState title="No simulation yet" hint="Pick a ticker." actions={[{ label: 'Try SPY, 1 year', onClick: a }, { label: 'Try BTC', onClick: b }]} />)
  expect(screen.getByText('No simulation yet')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Try SPY, 1 year' }))
  expect(a).toHaveBeenCalled()
  expect(b).not.toHaveBeenCalled()
})

test('JobProgress: percent, stage, elapsed + estimate, Cancel then Cancelling', () => {
  const cancel = vi.fn()
  const { rerender } = render(<JobProgress label="Backtest" pct={42.4} stage="Fitting" estSeconds={95} onCancel={cancel} />)
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  expect(screen.getByText('42%')).toBeInTheDocument()
  expect(screen.getByText(/Elapsed 0s · estimated 1m 35s/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(cancel).toHaveBeenCalledTimes(1)
  rerender(<JobProgress pct={null} cancelling onCancel={cancel} />)
  expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
  expect(screen.getAllByText('Cancelling…').length).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: /Cancelling/ })).toBeDisabled()
})

test('Badge, SampleBadge and Chip (toggle + remove)', () => {
  const sel = vi.fn()
  const rm = vi.fn()
  render(
    <>
      <Badge tone="up">Beats RW</Badge>
      <SampleBadge />
      <Chip selected onClick={sel} onRemove={rm} removeLabel="Remove SPY">SPY</Chip>
    </>,
  )
  expect(screen.getByText('Beats RW')).toBeInTheDocument()
  expect(screen.getByText('SAMPLE')).toBeInTheDocument()
  const chip = screen.getByRole('button', { name: 'SPY' })
  expect(chip).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(chip)
  fireEvent.click(screen.getByRole('button', { name: 'Remove SPY' }))
  expect(sel).toHaveBeenCalled()
  expect(rm).toHaveBeenCalled()
})

function Harness({ canvas = false }: { canvas?: boolean }) {
  const [mode, setMode] = useState<ChartMode>('2d')
  return (
    <ChartCard
      title="Path fan"
      subtitle="p05 to p95"
      info="How to read it"
      isSample
      mode={mode}
      onModeChange={setMode}
      modeLabels={{ '2d': '2D fan', '3d': '3D cloud' }}
      cameraRef={{ current: null }}
      cameraPresets
      summary="Median ends at 105."
      toolbar={<button type="button">CSV</button>}
      testId="cc"
    >
      {({ height, fullscreen, mode: m }) => <div data-testid="body" data-h={height} data-full={String(fullscreen)} data-mode={m}>{canvas ? 'c' : 'plot'}</div>}
    </ChartCard>
  )
}

test('ChartCard: region, SAMPLE badge, 2D/3D toggle, camera buttons only in 3D, toolbar slot, accessible summary', () => {
  render(<Harness />)
  const card = screen.getByRole('region', { name: 'Path fan' })
  expect(within(card).getByText('SAMPLE')).toBeInTheDocument()
  expect(within(card).getByText('Median ends at 105.')).toHaveClass('sr-only')
  expect(within(card).getByRole('button', { name: 'CSV' })).toBeInTheDocument()
  expect(within(card).queryByRole('button', { name: 'Reset camera' })).toBeNull()
  expect(within(card).getByRole('radio', { name: '2D fan' })).toBeChecked()
  fireEvent.click(within(card).getByRole('radio', { name: '3D cloud' }))
  expect(screen.getByTestId('body')).toHaveAttribute('data-mode', '3d')
  for (const n of ['Reset camera', 'Isometric view', 'Top view', 'Side view']) expect(within(card).getByRole('button', { name: n })).toBeInTheDocument()
})

test('ChartCard fullscreen: button toggles, Escape exits, the child gets the bigger height', () => {
  render(<Harness />)
  const normal = Number(screen.getByTestId('body').getAttribute('data-h'))
  expect(normal).toBe(420)
  fireEvent.click(screen.getByRole('button', { name: 'Fullscreen' }))
  // fullscreen renders the card in a portal on <body> (a transformed or filtered ancestor would trap position: fixed)
  const card = screen.getByTestId('cc')
  expect(card.parentElement).toBe(document.body)
  expect(card).toHaveAttribute('data-fullscreen', 'true')
  expect(screen.getByTestId('body')).toHaveAttribute('data-full', 'true')
  expect(Number(screen.getByTestId('body').getAttribute('data-h'))).not.toBe(normal)
  expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.getByTestId('cc')).not.toHaveAttribute('data-fullscreen')
  expect(screen.getByTestId('cc').parentElement).not.toBe(document.body)
})

test('ChartCard: 3D can be disabled with a reason (no WebGL)', () => {
  const on = vi.fn()
  render(<ChartCard title="Cloud" mode="2d" onModeChange={on} disable3d="needs WebGL"><span /></ChartCard>)
  expect(screen.getByRole('radio', { name: '3D' })).toBeDisabled()
  expect(screen.getByText('needs WebGL')).toBeInTheDocument()
})

test('SymbolPicker: type, API hits, Enter commits free text; chips in the dropdown commit', async () => {
  const f = vi.fn((u: string) =>
    Promise.resolve(new Response(JSON.stringify(u.includes('/symbols') ? [{ symbol: 'AAPL', name: 'Apple Inc', asset_class: 'equity', valid: true }] : {}), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  )
  vi.stubGlobal('fetch', f)
  const onChange = vi.fn()
  render(<SymbolPicker value="SPY" onChange={onChange} />)
  const box = screen.getByRole('combobox', { name: 'Ticker' })
  expect(box).toHaveValue('SPY')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'aap' } })
  expect(box).toHaveValue('AAP')
  await waitFor(() => expect(screen.getByRole('option', { name: /AAPL/ })).toBeInTheDocument(), { timeout: 3000 })
  fireEvent.keyDown(box, { key: 'ArrowDown' })
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onChange).toHaveBeenCalledWith('AAPL')
  // free text
  onChange.mockClear()
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'zzz' } })
  fireEvent.keyDown(box, { key: 'Enter' })
  await act(async () => undefined)
  expect(onChange).toHaveBeenCalledWith('ZZZ')
})

test('palette matching: exact > prefix > substring > words > in-order letters; no match is 0', () => {
  const item = { label: 'Backtest Studio', group: 'Go to', keywords: 'strategy' }
  expect(matchScore('backtest studio', item)).toBe(100)
  expect(matchScore('back', item)).toBe(80)
  expect(matchScore('studio', item)).toBe(60)
  expect(matchScore('strategy go', item)).toBe(40)
  expect(matchScore('bts', item)).toBe(20)
  expect(matchScore('zzz', item)).toBe(0)
  expect(matchScore('', item)).toBe(1)
})
