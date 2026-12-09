import { CircleDot, TriangleAlert, Wifi } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'
import { Icon } from './icons'

const HEALTH_POLL_MS = 10_000

/** Header indicator: polls GET /health every 10 s and on window focus. Never blocks the UI. */
export function ApiHealth({ pollMs = HEALTH_POLL_MS, onChange }: { pollMs?: number; /** Called with the latest state (null while checking). */ onChange?: (ok: boolean | null) => void }) {
  const [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => onChange?.(ok), [ok, onChange])

  const check = useCallback(() => {
    api.health().then(
      () => setOk(true),
      () => setOk(false),
    )
  }, [])

  useEffect(() => {
    check()
    const id = setInterval(check, pollMs)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', check)
    }
  }, [check, pollMs])

  const label = ok === null ? 'API ...' : ok ? 'API ok' : 'API offline'
  const tone = ok === null ? 'text-muted' : ok ? 'text-gain' : 'text-warning'
  return (
    <span
      role="status"
      data-testid="api-health"
      data-state={ok === null ? 'checking' : ok ? 'ok' : 'offline'}
      className={`inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-medium ${tone}`}
      title={ok === false ? 'The backend is not reachable on port 8000. Start it with scripts\\dev.ps1.' : 'Backend health (checked every 10 s)'}
    >
      <Icon icon={ok === null ? CircleDot : ok ? Wifi : TriangleAlert} size={14} className={ok === null ? 'animate-pulse' : undefined} />
      <span className="max-sm:sr-only">{label}</span>
    </span>
  )
}
