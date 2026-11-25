import { useCallback, useEffect, useState } from 'react'
import { api, type ConsoleInfo } from '../../api/client'
import type { components } from '../../api/types'
import { EmptyState, ErrorState, Skeleton } from '../../components'
import { renderMarkdown } from './markdown'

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

function VerdictBadge({ verdict }: { verdict: string | null | undefined }) {
  const v = (verdict ?? '').toUpperCase()
  const label = v.includes('FAIL') ? 'FAIL' : v.includes('PASS') ? 'PASS' : 'No verdict'
  const colour = label === 'FAIL' ? 'var(--c6)' : label === 'PASS' ? 'var(--c3)' : 'var(--text-dim)'
  return (
    <span className="inline-block rounded-full px-2 py-0.5 text-xs font-semibold" style={{ border: `1px solid ${colour}`, color: colour }}>
      {label}
    </span>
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
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <section aria-label="Omega Console" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Omega Console</h2>
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
            Read-only view of docs/. Nothing here writes to the project.
          </p>
        </div>
        <button type="button" className="glass cursor-pointer px-3 py-1 text-sm" onClick={() => void load()}>
          Reload
        </button>
      </div>

      {info === null && error === null && <Skeleton lines={5} label="Loading console" />}

      {error !== null && <ErrorState title="Could not load the console" detail={error} onRetry={() => void load()} />}

      {info !== null && error === null && <ConsoleBody info={info} selected={selected} onSelect={setSelected} />}
    </section>
  )
}

function ConsoleBody({ info, selected, onSelect }: { info: Info; selected: string | null; onSelect: (n: string) => void }) {
  if (info.waves.length === 0 && info.reports.length === 0 && !info.clarifications && !info.lessons) {
    return (
      <EmptyState
        title="No docs found"
        hint="The console reads docs/PLAN.md, docs/verify/*.md, docs/CLARIFICATIONS.md and docs/LESSONS.md from the repository root."
      />
    )
  }

  const progress = waveProgress(info.waves)
  const report = info.reports.find((r) => r.name === selected) ?? info.reports[0]

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <section aria-label="Wave status" className="glass grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <h3 className="text-base font-semibold">Waves</h3>
        {info.waves.length > 0 ? (
          <>
            <div className="grid gap-1">
              <p className="text-sm" data-testid="wave-progress">
                {progress.done} of {progress.total} waves done
              </p>
              <div
                role="img"
                aria-label={`${progress.done} of ${progress.total} waves done`}
                className="flex h-2 overflow-hidden rounded"
                style={{ background: 'var(--panel-border)' }}
              >
                {info.waves.filter((w) => !isLogRow(w.wave)).map((w) => (
                  <div
                    key={w.wave}
                    title={`${w.wave}: ${w.status}`}
                    style={{
                      flex: 1,
                      background: isWaveDone(w.status) ? 'var(--c3)' : 'transparent',
                      borderRight: '1px solid var(--bg)',
                    }}
                  />
                ))}
              </div>
            </div>
            <div className="max-w-full min-w-0 overflow-x-auto">
              <table className="w-full table-fixed text-left text-sm" style={{ overflowWrap: 'anywhere' }}>
                <caption className="sr-only">Wave status from docs/PLAN.md</caption>
                <thead>
                  <tr style={{ color: 'var(--text-dim)' }}>
                    <th scope="col" className="p-2">Wave</th>
                    <th scope="col" className="p-2">Status</th>
                    <th scope="col" className="p-2">Gate</th>
                  </tr>
                </thead>
                <tbody>
                  {info.waves.map((w) => (
                    <tr
                      key={w.wave}
                      className="border-t"
                      data-testid={isLogRow(w.wave) ? 'log-row' : 'wave-row'}
                      style={{ borderColor: 'var(--panel-border)', opacity: isLogRow(w.wave) ? 0.6 : 1 }}
                    >
                      <td className="p-2">{w.wave}</td>
                      <td className="p-2">
                        {isWaveDone(w.status) ? '✔ ' : ''}
                        {w.status}
                      </td>
                      <td className="p-2" style={{ overflowWrap: 'anywhere' }}>{w.gate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No wave table found in docs/PLAN.md.</p>
        )}
        <p className="text-sm">
          <span style={{ color: 'var(--text-dim)' }}>Next step: </span>
          {info.next_step ? info.next_step : 'No NEXT line in docs/PLAN.md.'}
        </p>
        <p className="text-sm">
          <span style={{ color: 'var(--text-dim)' }}>Decisions logged: </span>
          <span data-testid="decisions-count">{info.decisions}</span>
        </p>
      </section>

      <section aria-label="Verifier reports" className="glass grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <h3 className="text-base font-semibold">Verifier reports</h3>
        {info.reports.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-dim)' }}>No reports in docs/verify/ yet.</p>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[minmax(160px,220px)_minmax(0,1fr)]">
            <ul className="grid gap-1" aria-label="Report list">
              {info.reports.map((r) => {
                const active = report?.name === r.name
                return (
                  <li key={r.name}>
                    <button
                      type="button"
                      aria-pressed={active}
                      className="glass flex w-full cursor-pointer items-center justify-between gap-2 px-2 py-1 text-left text-sm"
                      style={active ? { borderColor: 'var(--accent)' } : undefined}
                      onClick={() => onSelect(r.name)}
                    >
                      <span className="font-mono">{r.name}</span>
                      <VerdictBadge verdict={r.verdict} />
                    </button>
                  </li>
                )
              })}
            </ul>
            {report && (
              <article aria-label={`Report ${report.name}`} className="min-w-0" data-testid="report-body">
                <p className="mb-2 text-xs" style={{ color: 'var(--text-dim)' }}>
                  Modified {report.modified}
                </p>
                {renderMarkdown(report.markdown)}
              </article>
            )}
          </div>
        )}
      </section>

      <MarkdownPanel title="Clarifications" source={info.clarifications} />
      <MarkdownPanel title="Lessons" source={info.lessons} />
    </div>
  )
}

function MarkdownPanel({ title, source }: { title: string; source: string }) {
  return (
    <details className="glass p-4" aria-label={title}>
      <summary className="cursor-pointer text-base font-semibold">{title}</summary>
      <div className="mt-3">
        {source.trim() ? renderMarkdown(source) : <p className="text-sm" style={{ color: 'var(--text-dim)' }}>Nothing recorded yet.</p>}
      </div>
    </details>
  )
}
