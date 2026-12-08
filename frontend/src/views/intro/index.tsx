import { ArrowRight, Eye, FlaskConical, ShieldCheck, Waypoints } from 'lucide-react'
import { useEffect } from 'react'
import { ButtonLink, Icon, Plate, Section } from '../../components'
import { Magnetic, Tilt } from '../../components/motion'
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

/** The Welcome view: what the lab is, what you can do, how to read a fan, and what it will never do. */
export default function IntroView() {
  useEffect(() => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1')
    } catch {
      /* storage may be blocked; the intro still works */
    }
  }, [])

  return (
    <div data-testid="intro-view" className="mx-auto grid w-full max-w-5xl min-w-0 gap-16 pb-16 pt-4 sm:pt-8">
      <section aria-label="Welcome" className="stagger grid min-w-0 justify-items-center gap-6 text-center">
        <Tilt className="grid min-w-0 justify-items-center gap-5">
          <h1 className="m-0 max-w-3xl font-display text-4xl font-semibold leading-[1.1] tracking-tight sm:text-6xl">
            A calm way to see <span className="grad-text">what might happen</span>
          </h1>
          <p className="m-0 max-w-xl text-lg text-text-dim">Simulate thousands of price paths, check predictions honestly, and test strategies.</p>
        </Tilt>
        <div className="flex flex-wrap justify-center gap-3">
          <Magnetic>
            <ButtonLink href="#/home" variant="primary" className="lift press">
              Enter the lab
              <Icon icon={ArrowRight} size={16} />
            </ButtonLink>
          </Magnetic>
          <ButtonLink href="#/simulate" variant="secondary" className="lift press">Run a first simulation</ButtonLink>
        </div>
      </section>

      <Plate label="Try it yourself" icon={Waypoints} as="section" ariaLabel="Try it yourself" testId="intro-try" bodyClassName="!p-4 sm:!p-6">
        <FanIllustration />
      </Plate>

      <Section id="what" title="What you can do" icon={Waypoints} className="stagger gap-5 md:grid-cols-3">
        {PILLARS.map((p) => (
          <Plate key={p.group} label={p.label} icon={p.icon} level={3} as="div" testId={`intro-pillar-${p.group.toLowerCase()}`} className="lift" reveal={false} bodyClassName="!gap-3 !p-5">
            <p className="m-0 text-text-dim">{p.line}</p>
            <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm">
              {VIEWS.filter((v) => v.group === p.group).map((v) => (
                <li key={v.id}><a href={`#/${v.id}`} className="press">{v.label}</a></li>
              ))}
            </ul>
          </Plate>
        ))}
      </Section>

      <Section id="read" title="How to read a fan" className="stagger gap-5 md:grid-cols-3">
        {READ.map((r) => (
          <div key={r.term} className="grid content-start gap-1">
            <h3 className="m-0 text-base font-semibold text-accent">{r.term}</h3>
            <p className="m-0 text-text-dim">{r.text}</p>
          </div>
        ))}
      </Section>

      <Section id="honest" title="Built to stay honest" icon={ShieldCheck} className="stagger">
        <ul className="m-0 grid list-none gap-2 p-0 text-text-dim sm:grid-cols-2">
          {HONEST.map((h) => (
            <li key={h} className="flex items-start gap-2"><Icon icon={ShieldCheck} size={16} className="mt-1 shrink-0 text-accent" />{h}</li>
          ))}
        </ul>
      </Section>

      <p data-testid="intro-trust" className="m-0 text-center text-sm text-text-dim">
        Research and education only. Not investment advice. It never places trades and never stores brokerage credentials.
      </p>
    </div>
  )
}
