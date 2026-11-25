import { Crown, Minus, ShieldCheck, ShieldX } from 'lucide-react'
import { Badge, Icon } from '../../components'
import { dmPhrase, fmt, fmtP, fmtPct, pitMaxGap, type Score, type SignificanceReport } from '../../charts/forecast/helpers'
import { groupLabel, modelIcon } from '../../charts/forecast/models'

/** Tiny PIT histogram bars (real pit_hist from the API) with the uniform share as a dashed line. */
function PitSpark({ hist, model }: { hist: readonly number[] | null | undefined; model: string }) {
  if (!hist || hist.length === 0) return <span className="text-muted">—</span>
  const max = Math.max(...hist, 1)
  const total = hist.reduce((a, b) => a + b, 0)
  const w = 64
  const h = 22
  const bw = w / hist.length
  const gap = pitMaxGap(hist)
  const uni = total > 0 ? (total / hist.length / max) * h : 0
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={w} height={h} role="img" aria-label={`PIT histogram of ${model}: ${hist.join(', ')} origins per bin`} className="shrink-0">
        {hist.map((v, i) => (
          <rect key={i} x={i * bw + 0.5} y={h - (v / max) * h} width={Math.max(1, bw - 1)} height={(v / max) * h} rx={1} fill="var(--c1)" opacity={0.85} />
        ))}
        <line x1={0} x2={w} y1={h - uni} y2={h - uni} stroke="var(--text)" strokeWidth={1} strokeDasharray="3 2" opacity={0.7} />
      </svg>
      {gap != null && <span className="num text-xs text-muted" title="Largest gap between a bin's share and a perfectly flat histogram">{`±${(gap * 100).toFixed(0)} pp`}</span>}
    </span>
  )
}

function BeatsBadge({ s, baseline }: { s: Score; baseline: boolean }) {
  if (baseline) return <Badge tone="info" icon={Minus} title="The yardstick: every other model is compared with this one.">Baseline</Badge>
  if (s.beats_random_walk == null) return <span className="text-muted">—</span>
  return s.beats_random_walk ? (
    <Badge tone="up" icon={ShieldCheck} title="Lower CRPS than random walk. Not proof by itself: see the DM test.">Beats random walk</Badge>
  ) : (
    <Badge tone="down" icon={ShieldX} title="CRPS is not lower than random walk.">Does not beat it</Badge>
  )
}

/** Ranked leaderboard: rank, model, CRPS (bar), 90% coverage, PIT sparkline, beats-RW badge and the DM test in plain words. */
export function Leaderboard({ scores, sig }: { scores: Score[]; sig: SignificanceReport }) {
  const finiteCrps = scores.map((s) => s.crps).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const maxCrps = Math.max(...finiteCrps, 0)
  return (
    <div className="min-w-0 overflow-x-auto" style={{ maxWidth: '100%' }} data-testid="leaderboard-visual">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th scope="col" className="px-2 py-2 font-medium">Rank</th>
            <th scope="col" className="px-2 py-2 font-medium">Model</th>
            <th scope="col" className="px-2 py-2 font-medium">CRPS (lower is better)</th>
            <th scope="col" className="px-2 py-2 font-medium">90% coverage</th>
            <th scope="col" className="px-2 py-2 font-medium">PIT shape</th>
            <th scope="col" className="px-2 py-2 font-medium">Versus random walk</th>
            <th scope="col" className="px-2 py-2 font-medium">DM test</th>
          </tr>
        </thead>
        <tbody>
          {scores.map((s, i) => {
            const g = sig.byModel[s.model]
            const base = g?.kind === 'baseline'
            const frac = maxCrps > 0 && typeof s.crps === 'number' && Number.isFinite(s.crps) ? Math.max(0.03, s.crps / maxCrps) : 0
            const covOff = typeof s.coverage90 === 'number' ? s.coverage90 - 0.9 : null
            const phraseTone = g?.kind === 'better' ? 'text-up' : g?.kind === 'worse' ? 'text-down' : 'text-muted'
            return (
              <tr key={s.model} className="border-t border-line align-middle transition-colors hover:bg-hover">
                <td className="px-2 py-2.5">
                  <span className={`num inline-grid size-7 place-items-center rounded-full text-xs font-semibold ${i === 0 ? 'bg-cyan/15 text-accent' : 'bg-hover text-muted'}`}>
                    {i === 0 ? <Icon icon={Crown} size={14} label="Rank 1" /> : i + 1}
                  </span>
                </td>
                <td className="px-2 py-2.5">
                  <span className="inline-flex items-center gap-2">
                    <Icon icon={modelIcon(s.model)} size={16} className="shrink-0 text-accent" />
                    <span>
                      <span className="num block font-semibold">{s.model}</span>
                      <span className="block text-xs text-muted">{groupLabel(s.model)}</span>
                    </span>
                  </span>
                </td>
                <td className="min-w-[150px] px-2 py-2.5">
                  <span className="num block font-semibold">{fmt(s.crps)}</span>
                  <span aria-hidden="true" className="mt-1 block h-1.5 w-full max-w-[140px] overflow-hidden rounded-full bg-hover">
                    <span className="block h-full rounded-full" style={{ width: `${frac * 100}%`, background: 'var(--grad)' }} />
                  </span>
                </td>
                <td className="px-2 py-2.5">
                  <span className="num block">{fmtPct(s.coverage90)}</span>
                  {covOff != null && (
                    <span className={`num text-xs ${Math.abs(covOff) <= 0.05 ? 'text-muted' : 'text-warn'}`}>{`target 90%, ${covOff >= 0 ? '+' : ''}${(covOff * 100).toFixed(1)} pp`}</span>
                  )}
                </td>
                <td className="px-2 py-2.5"><PitSpark hist={s.pit_hist} model={s.model} /></td>
                <td className="px-2 py-2.5"><BeatsBadge s={s} baseline={base} /></td>
                <td className="px-2 py-2.5">
                  <span className="num block">{base ? '—' : `p = ${fmtP(s.dm_pvalue)}`}</span>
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
