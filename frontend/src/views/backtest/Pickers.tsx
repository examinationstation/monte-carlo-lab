import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Icon, type LucideIcon } from '../../components'
import { modeName, plainWords, strategyName } from '../../lib/words'
import { MODE_GROUPS, modeMeta, strategyMeta } from './catalog'
import type { ModeInfo } from './formModel'

interface CardProps {
  icon: LucideIcon
  title: string
  blurb: string
  selected: boolean
  tabbable: boolean
  badge?: ReactNode
  onSelect: () => void
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void
  buttonRef: (el: HTMLButtonElement | null) => void
  testId?: string
}

function PickCard({ icon, title, blurb, selected, tabbable, badge, onSelect, onKeyDown, buttonRef, testId }: CardProps) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabbable ? 0 : -1}
      data-testid={testId}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`glass lift group flex min-w-0 cursor-pointer flex-col gap-1.5 p-3 text-left transition-colors ${
        selected ? 'bg-[color-mix(in_srgb,var(--accent-1)_16%,var(--glass))] shadow-lift' : ''
      }`}
    >
      <span className="flex items-center gap-2">
        <span className="coin !size-9 shrink-0" style={selected ? undefined : { ['--tone' as string]: 'var(--accent-3)' }} aria-hidden="true">
          <Icon icon={icon} size={16} />
        </span>
        <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{title}</span>
        {badge}
      </span>
      <span className="line-clamp-3 text-xs text-muted" title={blurb}>{blurb}</span>
    </button>
  )
}

/** Roving tabindex arrow key handling shared by both pickers: arrows move and select. */
function useRoving(values: string[], current: string, onChange: (v: string) => void) {
  const refs = useRef(new Map<string, HTMLButtonElement | null>())
  const tabbable = values.includes(current) ? current : values[0]
  const onKey = (v: string) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!dir) return
    e.preventDefault()
    const next = values[(values.indexOf(v) + dir + values.length) % values.length]
    onChange(next)
    refs.current.get(next)?.focus()
  }
  return { tabbable, onKey, setRef: (v: string) => (el: HTMLButtonElement | null) => void refs.current.set(v, el) }
}

const GRID = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 210px), 1fr))' } as const

/** Strategy cards with an icon and a one line explanation. The native select next to it stays the keyboard and automation fallback. */
export function StrategyPicker({ strategies, value, onChange }: { strategies: { name: string }[]; value: string; onChange: (name: string) => void }) {
  const names = strategies.map((s) => s.name)
  const r = useRoving(names, value, onChange)
  return (
    <div role="radiogroup" aria-label="Strategy cards" className="grid min-w-0 gap-2" style={GRID} data-testid="strategy-cards">
      {strategies.map((s) => {
        const m = strategyMeta(s.name)
        return (
          <PickCard
            key={s.name}
            icon={m.icon}
            title={strategyName(s.name)}
            blurb={m.blurb}
            selected={s.name === value}
            tabbable={s.name === r.tabbable}
            onSelect={() => onChange(s.name)}
            onKeyDown={r.onKey(s.name)}
            buttonRef={r.setRef(s.name)}
            testId={`strategy-card-${s.name}`}
          />
        )
      })}
    </div>
  )
}

/** Validation mode cards, grouped by what they answer. */
export function ModePicker({ modes, value, onChange }: { modes: ModeInfo[]; value: string; onChange: (name: string) => void }) {
  const known = new Set(MODE_GROUPS.map((g) => g.id))
  const groups = MODE_GROUPS.map((g) => ({ ...g, modes: modes.filter((m) => modeMeta(m.name).group === g.id) })).filter((g) => g.modes.length > 0)
  // Modes whose group is unknown still show up (in the last group).
  const stray = modes.filter((m) => !known.has(modeMeta(m.name).group))
  if (stray.length > 0 && groups.length > 0) groups[groups.length - 1].modes.push(...stray)
  const order = groups.flatMap((g) => g.modes.map((m) => m.name))
  const r = useRoving(order, value, onChange)
  return (
    <div role="radiogroup" aria-label="Validation mode cards" className="grid min-w-0 gap-4" data-testid="mode-cards">
      {groups.map((g) => (
        <div key={g.id} className="grid min-w-0 gap-2" data-testid={`mode-group-${g.id}`}>
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <Icon icon={g.icon} size={14} className="text-accent" />
              {g.title}
            </span>
            <span className="text-muted">{g.blurb}</span>
          </div>
          <div className="grid min-w-0 gap-2" style={GRID}>
            {g.modes.map((m) => {
              const meta = modeMeta(m.name, plainWords(m.description, false))
              return (
                <PickCard
                  key={m.name}
                  icon={meta.icon}
                  title={modeName(m.name)}
                  blurb={meta.blurb || plainWords(m.description, false)}
                  selected={m.name === value}
                  tabbable={m.name === r.tabbable}
                  badge={m.name === 'split' ? <Badge tone="warn">Weakest</Badge> : undefined}
                  onSelect={() => onChange(m.name)}
                  onKeyDown={r.onKey(m.name)}
                  buttonRef={r.setRef(m.name)}
                  testId={`mode-card-${m.name}`}
                />
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
