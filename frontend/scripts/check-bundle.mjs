// Bundle budget check. Run after `npm run build`: node scripts/check-bundle.mjs
//  - entry chunks (script + modulepreload in dist/index.html): <= 300 kB gzip in total
//  - every other lazy JS chunk except the plotly one: <= 150 kB gzip each
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ENTRY_LIMIT_KB = 300
const LAZY_LIMIT_KB = 150
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const entryNames = new Set()
for (const m of html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+\.js)"[^>]*>/g)) {
  entryNames.add(m[1].split('/').pop())
}

const files = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'))
const rows = files.map((f) => {
  const buf = readFileSync(join(dist, 'assets', f))
  return { file: f, kind: entryNames.has(f) ? 'entry' : /^plotly/i.test(f) ? 'plotly' : 'lazy', raw: buf.length, gz: gzipSync(buf, { level: 9 }).length }
})
rows.sort((a, b) => b.gz - a.gz)

const kb = (n) => (n / 1024).toFixed(1).padStart(9) + ' kB'
console.log('kind    file'.padEnd(46) + 'raw'.padStart(12) + 'gzip'.padStart(12))
for (const r of rows) console.log(`${r.kind.padEnd(7)} ${r.file.padEnd(38)}${kb(r.raw)}${kb(r.gz)}`)

const failures = []
const entryGz = rows.filter((r) => r.kind === 'entry').reduce((s, r) => s + r.gz, 0)
console.log(`\nentry total: ${(entryGz / 1024).toFixed(1)} kB gzip (limit ${ENTRY_LIMIT_KB})`)
if (entryNames.size === 0) failures.push('no entry chunks found in dist/index.html')
if (entryGz / 1024 > ENTRY_LIMIT_KB) failures.push(`entry chunks ${(entryGz / 1024).toFixed(1)} kB gzip > ${ENTRY_LIMIT_KB} kB`)
for (const r of rows) {
  if (r.kind === 'lazy' && r.gz / 1024 > LAZY_LIMIT_KB) failures.push(`${r.file} ${(r.gz / 1024).toFixed(1)} kB gzip > ${LAZY_LIMIT_KB} kB`)
}
if (!rows.some((r) => r.kind === 'plotly')) failures.push('no plotly chunk found (expected a chunk named plotly*): is plotly bundled into another chunk?')

if (failures.length) {
  console.error('\nBUNDLE BUDGET FAILED:\n - ' + failures.join('\n - '))
  process.exit(1)
}
console.log('bundle budget ok')
