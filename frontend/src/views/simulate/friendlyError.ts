import { paramName, plainWords } from '../../lib/words'

/** An API error message in plain words: a leading field id ("horizon_days: ...") becomes its full name, then the text is sanitised. */
export function friendlyError(message: string | null | undefined): string {
  const m = String(message ?? 'Unknown error')
  const lead = /^([a-z][a-z0-9]*(?:_[a-z0-9]+)+):\s*/.exec(m)
  const text = lead ? `${paramName(lead[1])}: ${m.slice(lead[0].length)}` : m
  return plainWords(text)
}
