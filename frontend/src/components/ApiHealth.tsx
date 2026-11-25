import { useCallback, useEffect, useState } from 'react'
import { api } from '../api/client'

export const HEALTH_POLL_MS = 10_000

/** Header indicator: polls GET /health every 10 s and on window focus. Never blocks the UI. */
export function ApiHealth({ pollMs = HEALTH_POLL_MS }: { pollMs?: number }) {
  const [ok, setOk] = useState<boolean | null>(null)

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
  const color = ok === null ? 'var(--text-dim)' : ok ? 'var(--accent)' : '#e69f00'
  return (
    <span
      role="status"
      data-testid="api-health"
      data-state={ok === null ? 'checking' : ok ? 'ok' : 'offline'}
      className="inline-flex items-center gap-1 text-xs"
      style={{ color }}
      title={ok === false ? 'The backend is not reachable on port 8000. Start it with scripts\dev.ps1.' : 'Backend health (checked every 10 s)'}
    >
      <span aria-hidden="true">{ok === null ? '○' : ok ? '●' : '▲'}</span>
      {label}
    </span>
  )
}
