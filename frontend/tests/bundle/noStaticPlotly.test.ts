import { describe, it, expect } from 'vitest'

const sources = import.meta.glob('../../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('plotly stays a lazy chunk', () => {
  it('no source file imports plotly.js-dist-min statically (only a dynamic import in usePlotly.ts)', () => {
    const offenders: string[] = []
    for (const [f, text] of Object.entries(sources)) {
      if (f.endsWith('plotly.d.ts')) continue
      if (/^\s*import\s[^;]*from\s+['"]plotly\.js-dist-min['"]/m.test(text)) offenders.push(f)
      else if (/import\(\s*['"]plotly\.js-dist-min['"]\s*\)/.test(text) && !f.endsWith('charts/usePlotly.ts')) offenders.push(f)
    }
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    expect(offenders).toEqual([])
  })
})
