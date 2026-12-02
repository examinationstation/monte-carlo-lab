import { useEffect, useState } from 'react'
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
    <div role="note" data-testid="snapshot-banner" className="mx-auto mt-3 w-full max-w-[1480px] px-2 sm:px-4">
      <p className="glass m-0 px-4 py-2 text-sm text-ink" title="Pages show the recorded runs. New settings need the lab running on your own computer.">
        <strong className="font-medium">Snapshot</strong> of real recorded runs{meta ? `, ${fmtDate(meta.recorded, 'short')}` : ''}. Not investment advice.
      </p>
    </div>
  )
}
