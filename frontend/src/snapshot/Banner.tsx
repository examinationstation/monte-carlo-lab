import { useEffect, useState } from 'react'
import { fmtDate } from '../lib/words'
import { snapshotMeta } from './replay'

/** Shown on every page of a snapshot build: what this copy is and what it can and cannot do. */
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
      <p className="glass lozenge m-0 px-4 py-2.5 text-sm text-ink">
        <strong>Snapshot.</strong> Every chart and table here is a real result recorded from the lab
        {meta ? ` on ${fmtDate(meta.recorded, 'long')}` : ''}. Pages show the recorded runs; new settings need the lab running on
        your own computer. Research and education only, not investment advice.
      </p>
    </div>
  )
}
