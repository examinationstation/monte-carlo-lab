import { Crown, Minus, ShieldCheck, ShieldX } from 'lucide-react'
import { Badge, Icon } from '../../components'
import type { TableColumn } from '../../gallery/types'
import { MISSING, modelName } from '../../lib/words'
import { fmtNumber } from '../../lib/format'
import { dmPhrase, fmt, fmtP, fmtPct, pitMaxGap, type Score, type SignificanceReport } from '../../charts/forecast/helpers'
import { groupLabel, modelIcon } from '../../charts/forecast/models'

/** Tiny histogram bars (real pit_hist from the API) with the uniform share as a dashed line. */
function PitSpark({ hist, model }: { hist: readonly number[] | null | undefined; model: string }) {
  if (!hist || hist.length === 0) return <span className="text-muted">{MISSING}</span>
  const max = Math.max(...hist, 1)
  const total = hist.reduce((a, b) => a + b, 0)
  const w = 64
  const h = 22
  const bw = w / hist.length
  const gap = pitMaxGap(hist)
  const uni = total > 0 ? (total / hist.length / max) * h : 0
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={w} height={h} role="img" aria-label={`Calibration histogram of ${modelName(model)}: ${hist.join(', ')} origins per bin`} className="shrink-0">
        {hist.map((v, i) => (
          <rect key={i} x={i * bw + 0.5} y={h - (v / max) * h} width={Math.max(1, bw - 1)} height={(v / max) * h} rx={1} fill="var(--accent)" opacity={0.85} />
        ))}
        <line x1={0} x2={w} y1={h - uni} y2={h - uni} stroke="var(--text-1)" strokeWidth={1} strokeDasharray="3 2" opacity={0.7} />
      </svg>
      {gap != null && <span className="num text-xs text-muted" title="Largest gap between a bin's share and a perfectly flat histogram">{`±${fmtNumber(gap * 100, { dp: 0 })} points`}</span>}
    </span>
  )
}

function BeatsBadge({ s, baseline }: { s: Score; baseline: boolean }) {
  if (baseline) return <Badge tone="accent" icon={Minus} title="The yardstick: every other model is compared with this one.">Baseline</Badge>
  if (s.beats_random_walk == null) return <span className="text-muted">{MISSING}</span>
  return s.beats_random_walk ? (
    <Badge tone="gain" icon={ShieldCheck} title="Lower score than random walk. Not proof by itself: see the Diebold Mariano test.">Beats random walk</Badge>
  ) : (
    <Badge tone="loss" icon={ShieldX} title="The score is not lower than random walk.">Does not beat it</Badge>
  )
}

/** Gallery columns and rows for the ranked leaderboard (what the rich table shows, already formatted). */
export function rankingRows(scores: Score[], sig: SignificanceReport): { columns: TableColumn[]; rows: Record<string, string>[] } {
  const columns: TableColumn[] = [
    { key: 'rank', label: 'Rank', align: 'right' },
    { key: 'model', label: 'Model' },
    { key: 'score', label: 'Continuous Ranked Probability Score', align: 'right' },
    { key: 'coverage', label: 'Coverage of the 90 percent band', align: 'right' },
    { key: 'beats', label: 'Versus Random Walk' },
    { key: 'test', label: 'Diebold Mariano test' },
  ]
  const rows = scores.map((s, i) => {
    const g = sig.byModel[s.model]
    const base = g?.kind === 'baseline'
    return {
      rank: String(i + 1),
      model: modelName(s.model),
      score: fmt(s.crps),
      coverage: fmtPct(s.coverage90),
      beats: base ? 'Baseline' : s.beats_random_walk == null ? MISSING : s.beats_random_walk ? 'Beats random walk' : 'Does not beat it',
      test: base ? 'The baseline itself' : `p = ${fmtP(s.dm_pvalue)}, ${dmPhrase(s.dm_pvalue, g?.kind)}`,
    }
  })
  return { columns, rows }
}

/** Ranked leaderboard: rank, model, score (bar), 90% coverage, calibration sparkline, beats Random Walk badge and the Diebold Mariano test in plain words. */
export function Leaderboard({ scores, sig }: { scores: Score[]; sig: SignificanceReport }) {
  const finiteCrps = scores.map((s) => s.crps).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const maxCrps = Math.max(...finiteCrps, 0)
  return (
    <div className="ledger-wrap min-w-0 overflow-x-auto" style={{ maxWidth: '100%' }} data-testid="leaderboard-visual">
      <table className="ledger min-w-[720px]" aria-label="Model ranking">
        <thead>
          <tr>
            <th scope="col">Rank</th>
            <th scope="col">Model</th>
            <th scope="col" title="Continuous Ranked Probability Score, lower is better">Score</th>
            <th scope="col" title="Share of outcomes inside the 90 percent band">Coverage</th>
            <th scope="col" title="Shape of the calibration histogram">Calibration</th>
            <th scope="col" title="Compared with Random Walk">Versus baseline</th>
            <th scope="col" title="Diebold Mariano test">Test</th>
          </tr>
        </thead>
        <tbody>
          {scores.map((s, i) => {
            const g = sig.byModel[s.model]
            const base = g?.kind === 'baseline'
            const frac = maxCrps > 0 && typeof s.crps === 'number' && Number.isFinite(s.crps) ? Math.max(0.03, s.crps / maxCrps) : 0
            const covOff = typeof s.coverage90 === 'number' ? s.coverage90 - 0.9 : null
            const phraseTone = g?.kind === 'better' ? 'text-gain' : g?.kind === 'worse' ? 'text-loss' : 'text-muted'
            return (
              <tr key={s.model} className="align-middle">
                <td>
                  <span className={`num inline-grid size-7 place-items-center rounded-md text-xs font-semibold ${i === 0 ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-muted'}`}>
                    {i === 0 ? <Icon icon={Crown} size={14} label="Rank 1" /> : i + 1}
                  </span>
                </td>
                <td>
                  <span className="inline-flex items-center gap-2">
                    <Icon icon={modelIcon(s.model)} size={16} className="shrink-0 text-accent" />
                    <span>
                      <span className="block font-semibold">{modelName(s.model)}</span>
                      <span className="block text-xs text-muted">{groupLabel(s.model)}</span>
                    </span>
                  </span>
                </td>
                <td className="min-w-[150px]">
                  <span className="num block font-semibold">{fmt(s.crps)}</span>
                  <span aria-hidden="true" className="mt-1 block h-1.5 w-full max-w-[140px] overflow-hidden rounded-sm bg-surface-2">
                    <span className="block h-full rounded-sm" style={{ width: `${frac * 100}%`, background: 'var(--accent)' }} />
                  </span>
                </td>
                <td>
                  <span className="num block">{fmtPct(s.coverage90)}</span>
                  {covOff != null && (
                    <span className={`num text-xs ${Math.abs(covOff) <= 0.05 ? 'text-muted' : 'text-warning'}`}>{`target 90%, ${fmtNumber(covOff * 100, { dp: 1, sign: 'always' })} points`}</span>
                  )}
                </td>
                <td><PitSpark hist={s.pit_hist} model={s.model} /></td>
                <td><BeatsBadge s={s} baseline={base} /></td>
                <td>
                  <span className="num block">{base ? MISSING : `p = ${fmtP(s.dm_pvalue)}`}</span>
                  <span className={`block text-xs ${phraseTone}`}>{dmPhrase(s.dm_pvalue, g?.kind)}</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
