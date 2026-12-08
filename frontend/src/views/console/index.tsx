import { useCallback, useEffect, useState } from 'react'
import {
  CircleAlert, CircleCheck, CircleDashed, ClipboardCheck, FileText, Flag, HelpCircle, Lightbulb,
  ListChecks, LoaderCircle, RefreshCw, ScrollText, ShieldCheck, ShieldQuestion, ShieldX,
} from 'lucide-react'
import { api, type ConsoleInfo } from '../../api/client'
import type { components } from '../../api/types'
import {
  Badge, Button, EmptyState, ErrorState, Icon, InfoTip, PageHeader, Plate, Section, Skeleton, StatGrid, StatTile, type LucideIcon, type Tone,
} from '../../components'
import { fmtDateTime } from '../../lib/words'
import { plainText, renderMarkdown } from './markdown'

/** Any text that comes from the repository documents is shown in plain words. */
const doc = (s: string | null | undefined): string => plainText(s ?? '')

type Info = ConsoleInfo
type WaveStatus = components['schemas']['WaveStatus']

/** A wave counts as done when PLAN.md's status cell says so and does not negate it. */
export function isWaveDone(status: string): boolean {
  return /\b(done|complete|completed|pass|passed)\b/i.test(status) && !/\b(not|pending|todo|progress)\b/i.test(status)
}

/** PLAN.md continuation rows such as "2 (log)" record a log entry for a wave, not a wave of their own. */
export function isLogRow(wave: string): boolean {
  return wave.includes('(log)')
}

export function waveProgress(waves: WaveStatus[]): { done: number; total: number } {
  const real = waves.filter((w) => !isLogRow(w.wave))
  return { done: real.filter((w) => isWaveDone(w.status)).length, total: real.length }
}

type StepState = 'done' | 'active' | 'blocked' | 'todo'

/** Visual state of a wave. Text is always shown too, so colour and icon only reinforce it. */
export function waveState(status: string): StepState {
  if (isWaveDone(status)) return 'done'
  if (/\b(fail|failed|blocked|error)\b/i.test(status)) return 'blocked'
  if (/\b(progress|running|active|building|wip)\b/i.test(status)) return 'active'
  return 'todo'
}

const STEP_ICON: Record<StepState, LucideIcon> = {
  done: CircleCheck,
  active: LoaderCircle,
  blocked: CircleAlert,
  todo: CircleDashed,
}
const STEP_TONE: Record<StepState, string> = {
  done: 'text-up border-up/50 bg-up/15',
  active: 'text-accent border-accent/50 bg-accent/15',
  blocked: 'text-down border-down/50 bg-down/15',
  todo: 'text-muted border-line-strong bg-hover',
}
/** A gate longer than this is cut in the table; the row's tooltip keeps the whole status and gate. */
const GATE_CHARS = 64
const STEP_LABEL: Record<StepState, string> = { done: 'Done', active: 'In progress', blocked: 'Blocked', todo: 'Planned' }

/** The verdict word: from the report's own "Verdict" line when it has one, else the stored verdict text. Whole words only. */
export function verdictWord(markdown: string | null | undefined, verdict: string | null | undefined): 'PASS' | 'FAIL' | null {
  for (const line of (markdown ?? '').split('\n')) {
    const m = /\bverdict\b[^\n]*?\b(PASS|FAIL)\b/i.exec(line)
    if (m) return m[1].toUpperCase() as 'PASS' | 'FAIL'
  }
  const v = verdict ?? ''
  if (/\bFAIL\b/i.test(v)) return 'FAIL'
  if (/\bPASS\b/i.test(v)) return 'PASS'
  return null
}

function VerdictBadge({ verdict, markdown }: { verdict: string | null | undefined; markdown?: string | null }) {
  const label = verdictWord(markdown, verdict) ?? 'No verdict'
  const tone: Tone = label === 'FAIL' ? 'down' : label === 'PASS' ? 'up' : 'neutral'
  const icon = label === 'FAIL' ? ShieldX : label === 'PASS' ? ShieldCheck : ShieldQuestion
  return (
    <Badge tone={tone} icon={icon}>
      {label}
    </Badge>
  )
}

export default function ConsoleView() {
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setInfo(await api.console())
      setError(null)
    } catch (e) {
      setError(doc(e instanceof Error ? e.message : String(e)))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section aria-label="Omega Console" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        view="console"
        actions={
          <>
            <InfoTip text="A view of the project documents that you cannot edit here. Nothing on this page changes the project." label="About this page" />
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void load()}>
              Reload
            </Button>
          </>
        }
      />

      {info === null && error === null && <Skeleton lines={5} label="Loading console" />}

      {error !== null && <ErrorState title="Could not load the console" detail={error} onRetry={() => void load()} />}

      {info !== null && error === null && <ConsoleBody info={info} selected={selected} onSelect={setSelected} />}
    </section>
  )
}

function ConsoleBody({ info, selected, onSelect }: { info: Info; selected: string | null; onSelect: (n: string) => void }) {
  const [open, setOpen] = useState(false)
  if (info.waves.length === 0 && info.reports.length === 0 && !info.clarifications && !info.lessons) {
    return (
      <EmptyState
        icon={ScrollText}
        title="No project documents found"
        hint="The console reads the project plan, the verifier reports, the clarifications and the lessons from the documents folder of the project."
        actions={[{ label: 'Reload', icon: RefreshCw, onClick: () => window.location.reload() }]}
      />
    )
  }

  const progress = waveProgress(info.waves)
  const report = info.reports.find((r) => r.name === selected) ?? info.reports[0]
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div className="stagger grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <Section id="overview" title="Overview" icon={ListChecks} reveal={false}>
      <StatGrid min={170}>
        <StatTile
          label="Waves done"
          value={`${progress.done} / ${progress.total}`}
          icon={ListChecks}
          tone="up"
          help="Build waves whose status in the project plan says done."
        />
        <StatTile
          label="Decisions"
          value={<span data-testid="decisions-count">{info.decisions}</span>}
          icon={ClipboardCheck}
          tone="accent"
          help="Entries recorded in the decision log."
        />
        <StatTile
          label="Reports"
          value={info.reports.length}
          icon={ShieldCheck}
          tone="info"
          help="Reports written by the independent verifier."
        />
      </StatGrid>
      </Section>

      <Section id="waves" title="Waves" icon={Flag} reveal={false}>
      <Plate label="Timeline" icon={Flag} level={3} tone="up" ariaLabel="Wave status" bodyClassName="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 !p-4 !pt-8 sm:!p-5 sm:!pt-9">
        {info.waves.length > 0 ? (
          <>
            <div className="grid gap-2">
              <p className="text-sm" data-testid="wave-progress">
                {progress.done} of {progress.total} waves done
              </p>
              <div
                role="img"
                aria-label={`${progress.done} of ${progress.total} waves done`}
                className="flex h-2 overflow-hidden rounded-full"
                style={{ background: 'var(--hover)' }}
              >
                <div style={{ width: `${pct}%`, background: 'var(--grad)' }} />
              </div>
            </div>
            <div className="max-w-full min-w-0 overflow-x-auto">
              <table className="w-full table-fixed text-left text-sm" style={{ overflowWrap: 'anywhere', minWidth: 520 }}>
                <caption className="sr-only">Wave status from the project plan</caption>
                <thead>
                  <tr className="text-xs text-muted">
                    <th scope="col" className="w-[28%] p-2 font-medium">Wave</th>
                    <th scope="col" className="w-[22%] p-2 font-medium">Status</th>
                    <th scope="col" className="p-2 font-medium">Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {info.waves.map((w) => {
                    const st = waveState(w.status)
                    const gate = doc(w.gate)
                    return (
                      <tr
                        key={w.wave}
                        className="border-t border-line"
                        data-testid={isLogRow(w.wave) ? 'log-row' : 'wave-row'}
                        style={{ opacity: isLogRow(w.wave) ? 0.6 : 1 }}
                        title={`${doc(w.status)}${gate ? `. ${gate}` : ''}`}
                      >
                        <td className="p-2 font-medium">{doc(w.wave)}</td>
                        <td className="p-2">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold ${STEP_TONE[st]}`}>
                            <Icon icon={STEP_ICON[st]} size={12} />
                            {STEP_LABEL[st]}
                          </span>
                        </td>
                        <td className="p-2 text-muted">{gate.length > GATE_CHARS ? `${gate.slice(0, GATE_CHARS).trimEnd()}…` : gate}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted">No wave table was found in the project plan.</p>
        )}
        <p className="m-0 rounded-xl bg-hover px-4 py-2.5 text-sm">
          <span className="text-muted">Next: </span>
          {info.next_step ? doc(info.next_step) : 'No next step is written in the project plan yet.'}
        </p>
      </Plate>
      </Section>

      <Section id="reports" title="Reports" icon={ShieldCheck} reveal={false}>
      <Plate label="Verdicts" icon={ShieldCheck} level={3} tone="info" bodyClassName="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 !p-4 !pt-8 sm:!p-5 sm:!pt-9">
        {info.reports.length === 0 ? (
          <p className="text-sm text-muted">No verifier reports yet.</p>
        ) : (
          <>
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3" aria-label="Report list">
              {info.reports.map((r) => {
                const active = report?.name === r.name
                return (
                  <li key={r.name}>
                    <button
                      type="button"
                      aria-pressed={active}
                      className="lift press flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-left text-sm transition-colors hover:bg-hover"
                      style={{
                        boxShadow: active ? 'inset 0 0 0 1px var(--accent-1)' : 'inset 0 0 0 1px var(--border)',
                        background: active ? 'color-mix(in srgb, var(--accent-1) 12%, transparent)' : 'transparent',
                        color: 'var(--text)',
                      }}
                      onClick={() => {
                        onSelect(r.name)
                        setOpen(true)
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Icon icon={FileText} size={16} />
                        <span className="min-w-0 font-mono" style={{ overflowWrap: 'anywhere' }}>{doc(r.name)}</span>
                      </span>
                      <VerdictBadge verdict={r.verdict} markdown={r.markdown} />
                    </button>
                  </li>
                )
              })}
            </ul>
            {report && (
              <details className="min-w-0" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
                <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">Read report</summary>
                <article aria-label={`Report ${doc(report.name)}`} className="glass mt-3 min-w-0 !p-4" data-testid="report-body">
                  <p className="mb-3 text-xs text-muted">Modified {fmtDateTime(report.modified)}</p>
                  {renderMarkdown(report.markdown)}
                </article>
              </details>
            )}
          </>
        )}
      </Plate>
      </Section>

      <Section id="notes" title="Notes" icon={Lightbulb} reveal={false} className="grid gap-5">
      <MarkdownPanel title="Clarifications" icon={HelpCircle} source={info.clarifications} />
      <MarkdownPanel title="Lessons" icon={Lightbulb} source={info.lessons} />
      </Section>
    </div>
  )
}

function MarkdownPanel({ title, icon, source }: { title: string; icon: LucideIcon; source: string }) {
  return (
    <Plate label={title} icon={icon} level={3} bodyClassName="!p-4 !pt-8 sm:!p-5 sm:!pt-9">
      <details className="min-w-0" aria-label={title}>
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">Read</summary>
        <div className="mt-3 min-w-0">
          {source.trim() ? renderMarkdown(source) : <p className="text-sm text-muted">Nothing recorded yet.</p>}
        </div>
      </details>
    </Plate>
  )
}
