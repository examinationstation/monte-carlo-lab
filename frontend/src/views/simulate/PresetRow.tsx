import { InfoTip, Segmented } from '../../components'
import { PRESETS, activePreset, applyPreset, presetAvailable, type PresetId } from '../../state/presets'
import { useSimStore } from '../../state/simStore'

type Value = PresetId | 'custom'

export interface PresetRowProps {
  /** `param_keys` of the selected engine from the catalogue. */
  paramKeys: string[] | undefined
  /** Fitted daily parameters (from the last run); presets need mu and sigma. */
  fit: Record<string, unknown> | undefined
  /** Called after a preset set the inputs (the form opens its Advanced block and schedules an automatic update). */
  onApplied: () => void
}

/**
 * Outlook presets: Conservative, Balanced and Aggressive set the drift and volatility inputs from the fitted values (daily
 * units, see state/presets.ts). They are shortcuts to inputs a user could type; they never change the engine maths.
 */
export function PresetRow({ paramKeys, fit, onApplied }: PresetRowProps) {
  const overrides = useSimStore((s) => s.overrides)
  const horizon = useSimStore((s) => s.horizon)
  // Until the engine catalogue has loaded, a fitted result still tells which parameters exist.
  const keys = paramKeys ?? (fit ? Object.keys(fit) : ['mu', 'sigma'])
  const avail = presetAvailable(keys, fit)
  const mu = fit?.mu
  const sigma = fit?.sigma
  const fitted = typeof mu === 'number' && typeof sigma === 'number' ? { mu, sigma } : undefined
  const active = avail.ok ? activePreset({ overrides, horizon }, fitted) : null
  const current = PRESETS.find((p) => p.id === active)
  return (
    <div data-testid="preset-row" className="grid min-w-0 gap-2">
      <div className="flex items-center gap-1 [&>div:first-child]:flex [&>div:first-child]:min-w-0 [&>div:first-child]:flex-1 [&>div:first-child]:flex-nowrap [&>div:first-child_button]:min-w-0 [&>div:first-child_button]:flex-1 [&>div:first-child_button]:justify-center [&>div:first-child_button]:whitespace-nowrap [&>div:first-child_button]:px-1.5">
        <Segmented<Value>
          size="sm"
          label="Outlook"
          value={active ?? 'custom'}
          onChange={(v) => {
            if (v === 'custom' || !fitted) return
            applyPreset(v, fitted)
            onApplied()
          }}
          options={PRESETS.map((p) => ({ value: p.id as Value, label: p.label, disabled: !avail.ok }))}
        />
        <InfoTip text={PRESETS.map((p) => `${p.label}: ${p.line}.`).join(' ')} label="About these presets" />
      </div>
      <p className="text-xs text-muted" data-testid="preset-line">
        {!avail.ok ? avail.reason : current ? current.line : 'Custom drift or volatility'}
      </p>
    </div>
  )
}
