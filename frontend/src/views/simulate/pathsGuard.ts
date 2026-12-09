import { fmtInt } from '../../lib/format'

/**
 * The paths field is typed free text until Enter or blur. While the typed number is outside the allowed range the form
 * shows a message and must not run: this flag is read by the Run button and the keyboard shortcuts.
 */
let invalid = false

export function setPathsInvalid(v: boolean): void {
  invalid = v
}

export function pathsInvalid(): boolean {
  return invalid
}

/** The message for a typed path count, or null when it is fine (an empty or non numeric box has its own message). */
export function pathsMessage(text: string, min: number, max: number): string | null {
  if (text.trim() === '') return null
  const n = Number(text)
  if (!Number.isFinite(n)) return null
  if (n < min) return `At least ${fmtInt(min)} paths are needed.`
  if (n > max) return `At most ${fmtInt(max)} paths are allowed.`
  return null
}
