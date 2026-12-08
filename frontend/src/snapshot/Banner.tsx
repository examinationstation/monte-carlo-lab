import { Info } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SampleBadge } from '../components/Badge'
import { Notice } from '../components/Feedback'
import { PAGE_MAX } from '../components/styles'
import { fmtDate } from '../lib/words'
import { snapshotMeta } from './replay'

/** Shown on every page of a snapshot build: ONE short line. What it cannot do sits in the title attribute. */
export function SnapshotBanner() {
  const [meta, setMeta] = useState<{ recorded: string; runs: number } | null>(null)
  useEffect(() => {
    let alive = true
    void snapshotMeta().then((m) => alive && setMeta(m))
    return () => {
      alive = false
    }
  }, [])
  return (
    <div role="note" data-testid="snapshot-banner" className={`mx-auto mt-4 w-full ${PAGE_MAX} px-4 sm:px-6`}>
      <Notice tone="warning" icon={Info}>
        <p className="m-0 flex flex-wrap items-center gap-2" title="Pages show the recorded runs. New settings need the lab running on your own computer.">
          <SampleBadge />
          <span>
            <strong className="font-medium text-ink">Snapshot</strong> of real recorded runs{meta ? `, ${fmtDate(meta.recorded, 'short')}` : ''}. Not investment advice.
          </span>
        </p>
      </Notice>
    </div>
  )
}
