import '@testing-library/jest-dom/vitest'
import { afterEach, beforeEach } from 'vitest'

// Home is the default view since Wave 8. Legacy tests that render <App /> and expect the Path Fan form
// start from #/simulate; a test that wants the real default sets `window.location.hash = ''` in its own
// beforeEach / body (which runs after this hook).
// Wave 12: an empty hash goes to the intro on a first visit. Tests are never a first visit; a test of the gate removes the flag itself.
beforeEach(() => {
  try {
    window.localStorage.setItem('omega-intro-seen', '1')
  } catch { /* ignore */ }
  if (!window.location.hash) window.location.hash = '#/simulate'
})

// jsdom has no canvas: getContext() would only log "Not implemented" and return null. Return null quietly
// (the backdrop and detectWebGL both handle it). Tests that need a context spy on this method themselves.
HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext']

// ---------------------------------------------------------------------------------------------------------------
// Wave 13: zero console noise. A test fails on any console.error or console.warn it causes (React act warnings, key
// warnings, unhandled API errors, Plotly complaints). Do not silence a warning by mocking console in your own test:
// fix its cause, or, when it is unavoidable, add one entry here with the reason.
// ---------------------------------------------------------------------------------------------------------------
const ALLOWED_CONSOLE: { pattern: RegExp; reason: string }[] = [
  // Add { pattern, reason } entries only for noise that cannot be fixed in the code under test.
]

const realError = console.error
const realWarn = console.warn
let seen: string[] = []

const record = (level: 'error' | 'warn') => (...args: unknown[]) => {
  const text = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : safeString(a))).join(' ')
  if (ALLOWED_CONSOLE.some((a) => a.pattern.test(text))) return
  seen.push(`console.${level}: ${text.slice(0, 400)}`)
}

function safeString(a: unknown): string {
  try {
    return typeof a === 'object' ? JSON.stringify(a) : String(a)
  } catch {
    return String(a)
  }
}

beforeEach(() => {
  seen = []
  console.error = record('error')
  console.warn = record('warn')
})

afterEach(() => {
  const found = seen
  seen = []
  console.error = realError
  console.warn = realWarn
  if (found.length) throw new Error(`The test wrote to the console (fix the cause, or add an allow list entry with a reason in tests/setup.ts):\n${found.join('\n')}`)
})
