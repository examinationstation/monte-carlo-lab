import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { EASE, MOTION, easeCss } from '../../src/components/motion/tokens'

const css = readFileSync(resolve(process.cwd(), 'src/theme.css'), 'utf8')
/** The first declaration of a custom property in theme.css (the base block comes first). */
function decl(name: string): string | undefined {
  const m = css.match(new RegExp(`${name}:\\s*([^;]+);`))
  return m ? m[1].trim() : undefined
}
const ready = decl('--dur-draw') !== undefined && decl('--ease-spring') !== undefined
const ms = (v: string | undefined) => (v === undefined ? NaN : Number(v.replace(/ms$/, '')))
const bez = (v: string | undefined) => (v?.match(/cubic-bezier\(([^)]+)\)/)?.[1] ?? '').split(',').map((x) => Number(x.trim()))

describe('motion tokens mirror theme.css', () => {
  test.skipIf(!ready)(
    'MOTION and EASE equal the values in src/theme.css (skipped only if theme.css lacks --dur-draw and --ease-spring)',
    () => {
      expect(ms(decl('--dur-fast'))).toBe(MOTION.fast)
      expect(ms(decl('--dur-base'))).toBe(MOTION.base)
      expect(ms(decl('--dur-slow'))).toBe(MOTION.slow)
      expect(ms(decl('--dur-draw'))).toBe(MOTION.draw)
      expect(ms(decl('--stagger'))).toBe(MOTION.stagger)
      expect(bez(decl('--ease-out'))).toEqual([...EASE.out])
      expect(bez(decl('--ease-in'))).toEqual([...EASE.in])
      expect(bez(decl('--ease-in-out'))).toEqual([...EASE.inOut])
      expect(bez(decl('--ease-spring'))).toEqual([...EASE.spring])
    },
  )

  test('durations stay within 150 to 400 ms and the stagger cap is six', () => {
    for (const k of ['fast', 'base', 'slow', 'draw'] as const) {
      expect(MOTION[k]).toBeGreaterThanOrEqual(150)
      expect(MOTION[k]).toBeLessThanOrEqual(400)
    }
    expect(MOTION.staggerMax).toBe(6)
    expect(MOTION.stagger).toBe(40)
  })

  test('easeCss writes the cubic bezier from the mirror', () => {
    expect(easeCss('out')).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
    expect(easeCss('inOut')).toBe('cubic-bezier(0.65, 0, 0.35, 1)')
    expect(easeCss('spring')).toBe('cubic-bezier(0.34, 1.12, 0.64, 1)')
  })
})
