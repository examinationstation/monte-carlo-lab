import { ArrowRight, Eye, FlaskConical, ShieldCheck, Waypoints } from 'lucide-react'
import { useEffect } from 'react'
import { ButtonLink, Card, Icon } from '../../components'
import { VIEWS, type ViewGroup } from '../meta'
import { FanIllustration } from './FanIllustration'

export const INTRO_SEEN_KEY = 'omega-intro-seen'

const PILLARS: { group: ViewGroup; label: string; line: string; icon: typeof Waypoints }[] = [
  { group: 'Simulate', label: 'Simulate', line: 'Thousands of possible futures from one starting price.', icon: Waypoints },
  { group: 'Predict', label: 'Predict', line: 'Models that forecast, scored against what really happened.', icon: Eye },
  { group: 'Strategy', label: 'Test', line: 'Strategies tried on past data, with overfitting penalties.', icon: FlaskConical },
]

const READ: { term: string; text: string }[] = [
  { term: 'Median', text: 'The middle path. Half end above it, half below.' },
  { term: 'Likely range', text: 'Nine in ten paths land inside the shaded band.' },
  { term: 'Chance of a gain', text: 'The share of paths that finish above the start.' },
]

const HONEST: string[] = [
  'No lookahead: a signal fills on the next bar.',
  'Out of sample testing.',
  'Overfitting penalties, such as the deflated Sharpe ratio.',
  'Sample data is always labelled.',
]

/** The Welcome view: what the lab is, what you can do, how to read a fan, and what it will never do. One column, 720 px measure. */
export default function IntroView() {
  useEffect(() => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1')
    } catch {
      /* storage may be blocked; the intro still works */
    }
  }, [])

  return (
    <div data-testid="intro-view" className="mx-auto grid w-full max-w-[720px] min-w-0 gap-10 pb-12 pt-2">
      <section aria-label="Welcome" className="grid min-w-0 gap-4">
        <h1 className="m-0 text-2xl font-semibold">A calm way to see what might happen</h1>
        <p className="m-0 text-base text-ink-2">Simulate thousands of price paths, check predictions honestly, and test strategies.</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="#/home" variant="primary">
            Enter the lab
            <Icon icon={ArrowRight} size={16} />
          </ButtonLink>
          <ButtonLink href="#/simulate" variant="secondary">Run a first simulation</ButtonLink>
        </div>
      </section>

      <Card title="Try it yourself" ariaLabel="Try it yourself" testId="intro-try">
        <FanIllustration />
      </Card>

      <section aria-labelledby="intro-what" className="grid min-w-0 gap-4">
        <h2 id="intro-what" className="m-0 text-base font-semibold">What you can do</h2>
        <div className="grid gap-4">
          {PILLARS.map((p) => (
            <Card key={p.group} title={p.label} level={3} as="div" testId={`intro-pillar-${p.group.toLowerCase()}`}>
              <p className="m-0 text-ink-2">{p.line}</p>
              <ul className="m-0 mt-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">
                {VIEWS.filter((v) => v.group === p.group).map((v) => (
                  <li key={v.id}><a href={`#/${v.id}`}>{v.label}</a></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>

      <section aria-labelledby="intro-read" className="grid min-w-0 gap-4">
        <h2 id="intro-read" className="m-0 text-base font-semibold">How to read a fan</h2>
        <div className="grid gap-3">
          {READ.map((r) => (
            <div key={r.term} className="grid content-start gap-1">
              <h3 className="m-0 text-sm font-semibold text-accent">{r.term}</h3>
              <p className="m-0 text-ink-2">{r.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="intro-honest" className="grid min-w-0 gap-4">
        <h2 id="intro-honest" className="m-0 text-base font-semibold">Built to stay honest</h2>
        <ul className="m-0 grid list-none gap-2 p-0 text-ink-2">
          {HONEST.map((h) => (
            <li key={h} className="flex items-start gap-2"><Icon icon={ShieldCheck} size={16} className="mt-1 shrink-0 text-accent" />{h}</li>
          ))}
        </ul>
      </section>

      <p data-testid="intro-trust" className="m-0 text-sm text-ink-2">
        Research and education only. Not investment advice. It never places trades and never stores brokerage credentials.
      </p>
    </div>
  )
}
