import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Badge, Icon, InfoTip, type LucideIcon } from '../../components'
import { modeName, plainWords, strategyName } from '../../lib/words'
import { MODE_GROUPS, modeMeta, strategyMeta } from './catalog'
import type { ModeInfo } from './formModel'

interface CardProps {
  icon: LucideIcon
  title: string
  /** At most four words, shown on the card. */
  short: string
  /** The full explanation, shown in the info tip. */
  blurb: string
  selected: boolean
  tabbable: boolean
  badge?: ReactNode
  onSelect: () => void
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void
  buttonRef: (el: HTMLButtonElement | null) => void
  testId?: string
}

function PickCard({ icon, title, short, blurb, selected, tabbable, badge, onSelect, onKeyDown, buttonRef, testId }: CardProps) {
  return (
    <div
      onClick={onSelect}
      className={`group flex h-full min-h-14 min-w-0 cursor-pointer items-center gap-1 rounded-lg border py-3 pl-3 pr-2 transition-colors ${
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <button
        ref={buttonRef}
        type="button"
        role="radio"
        aria-checked={selected}
        tabIndex={tabbable ? 0 : -1}
        data-testid={testId}
        onClick={(e) => { e.stopPropagation(); onSelect() }}
        onKeyDown={onKeyDown}
        className="flex min-w-0 cursor-pointer items-center gap-3 rounded-md border-0 bg-transparent p-0 text-left"
      >
        <span className={`grid size-8 shrink-0 place-items-center rounded-md ${selected ? 'bg-surface text-accent' : 'bg-surface-2 text-muted'}`} aria-hidden="true">
          <Icon icon={icon} size={15} />
        </span>
        <span className="min-w-0">
          <span className="flex min-w-0 items-center gap-x-2">
            <span className="min-w-0 break-words text-sm font-semibold">{title}</span>
            {badge}
          </span>
          {short && <span className="block text-xs text-muted">{short}</span>}
        </span>
      </button>
      {blurb && (
        <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
          <InfoTip text={blurb} label={`About ${title}`} />
        </span>
      )}
    </div>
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

const GRID = 'grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2'

/** Strategy cards with an icon and a one line explanation. The native select next to it stays the keyboard and automation fallback. */
export function StrategyPicker({ strategies, value, onChange }: { strategies: { name: string }[]; value: string; onChange: (name: string) => void }) {
  const names = strategies.map((s) => s.name)
  const r = useRoving(names, value, onChange)
  return (
    <div role="radiogroup" aria-label="Strategy cards" className={GRID} data-testid="strategy-cards">
      {strategies.map((s) => {
        const m = strategyMeta(s.name)
        return (
          <PickCard
            key={s.name}
            icon={m.icon}
            title={strategyName(s.name)}
            short={m.short}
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
          <div className="flex items-center gap-1 text-xs">
            <span className="inline-flex items-center gap-2 font-semibold">
              <Icon icon={g.icon} size={14} className="text-accent" />
              {g.title}
            </span>
            <InfoTip text={g.blurb} label={`About ${g.title}`} />
          </div>
          <div className={GRID}>
            {g.modes.map((m) => {
              const meta = modeMeta(m.name, plainWords(m.description, false))
              return (
                <PickCard
                  key={m.name}
                  icon={meta.icon}
                  title={modeName(m.name)}
                  short={meta.short}
                  blurb={meta.blurb || plainWords(m.description, false)}
                  selected={m.name === value}
                  tabbable={m.name === r.tabbable}
                  badge={m.name === 'split' ? <Badge tone="warning">Weakest</Badge> : undefined}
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
