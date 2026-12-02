/**
 * Keeps the snapshot small enough to host: History lists only the runs made by the recording session
 * (created at or after meta.started),
 * and older runs' details are dropped (they would open with the snapshot's "not recorded" note anyway).
 * Run from frontend/ after record-snapshot.mjs:  node scripts/prune-snapshot.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { snapshotHash, snapshotKey } from './snapshot-hash.mjs'

const DIR = path.resolve('.snapshot')
const meta = JSON.parse(fs.readFileSync(path.join(DIR, 'meta.json'), 'utf8'))
const opened = new Set(meta.uiRuns ?? []) // runs the pages loaded while recording (Home's saved terrain run, for example)
const fromThisRecording = (r) =>
  opened.has(r.run_id) || (meta.started ? String(r.created_at) >= meta.started : String(r.created_at).startsWith(meta.recorded))
const isRunList = (b) => Array.isArray(b) && b.length > 0 && b.every((r) => r && typeof r.run_id === 'string' && 'created_at' in r)

const all = new Set()
const kept = new Set()
for (const f of fs.readdirSync(DIR)) {
  if (f === 'meta.json') continue
  const file = path.join(DIR, f)
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!isRunList(rec.body)) continue
  for (const r of rec.body) {
    all.add(r.run_id)
    if (fromThisRecording(r)) kept.add(r.run_id)
  }
  rec.body = rec.body.filter(fromThisRecording)
  fs.writeFileSync(file, JSON.stringify(rec))
}
let removed = 0
for (const id of all) {
  if (kept.has(id)) continue
  const file = path.join(DIR, `${snapshotHash(snapshotKey('GET', `/runs/${encodeURIComponent(id)}`, null))}.json`)
  if (fs.existsSync(file)) {
    fs.rmSync(file)
    removed++
  }
}
fs.writeFileSync(path.join(DIR, 'meta.json'), JSON.stringify({ ...meta, runs: kept.size }))
const bytes = fs.readdirSync(DIR).reduce((s, f) => s + fs.statSync(path.join(DIR, f)).size, 0)
console.log(`kept ${kept.size} runs from this recording (${meta.started ?? meta.recorded}), removed ${removed} older run details; ${fs.readdirSync(DIR).length} files, ${(bytes / 1e6).toFixed(1)} MB`)
