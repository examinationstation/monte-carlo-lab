/**
 * Builds the hostable snapshot site into dist-snapshot/ (run from frontend/ after record + prune):
 *   node scripts/build-snapshot.mjs
 * 1. vite build with VITE_SNAPSHOT=1 (relative asset paths),
 * 2. copies .snapshot/ to dist-snapshot/snapshot/,
 * 3. writes U+FFFD characters in built JS as the escape � (same meaning inside string and regex
 *    literals; some hosts reject the raw character),
 * 4. writes page.html (the index.html head and body without the document skeleton, for hosts that wrap pages),
 * 5. writes publish-batches.json: file lists of at most 58 MB and 240 files each.
 */
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.resolve('dist-snapshot')
fs.rmSync(OUT, { recursive: true, force: true })
execSync('npx vite build --outDir dist-snapshot', { stdio: 'inherit', env: { ...process.env, VITE_SNAPSHOT: '1' } })
fs.cpSync(path.resolve('.snapshot'), path.join(OUT, 'snapshot'), { recursive: true })

let escaped = 0
for (const f of fs.readdirSync(path.join(OUT, 'assets'))) {
  if (!f.endsWith('.js')) continue
  const p = path.join(OUT, 'assets', f)
  const t = fs.readFileSync(p, 'utf8')
  if (t.includes('�')) {
    escaped += t.split('�').length - 1
    fs.writeFileSync(p, t.replaceAll('�', '\\ufffd'))
  }
}

const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8').replace(/^﻿/, '')
const head = html.match(/<head>([\s\S]*)<\/head>/)[1].replace(/\s*<meta charset[^>]*>/, '').replace(/\s*<meta name="viewport"[^>]*>/, '')
const body = html.match(/<body>([\s\S]*)<\/body>/)[1]
fs.writeFileSync(path.join(OUT, 'page.html'), `${head.trim()}\n${body.trim()}\n`)

const files = []
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p)
    else {
      const rel = path.relative(OUT, p).split(path.sep).join('/')
      if (!['index.html', 'page.html', 'publish-batches.json'].includes(rel)) files.push([rel, fs.statSync(p).size])
    }
  }
}
walk(OUT)
files.sort((a, b) => Number(a[0].startsWith('snapshot/')) - Number(b[0].startsWith('snapshot/')) || a[0].localeCompare(b[0]))
const batches = []
let cur = []
let size = 0
for (const [f, s] of files) {
  if (cur.length && (size + s > 58e6 || cur.length >= 240)) {
    batches.push(cur)
    cur = []
    size = 0
  }
  cur.push(f)
  size += s
}
if (cur.length) batches.push(cur)
fs.writeFileSync(path.join(OUT, 'publish-batches.json'), JSON.stringify(batches))
const total = files.reduce((s, [, n]) => s + n, 0)
console.log(`dist-snapshot: ${files.length} files, ${(total / 1e6).toFixed(1)} MB, ${batches.length} publish batches, ${escaped} characters escaped`)
