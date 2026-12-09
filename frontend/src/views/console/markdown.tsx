import { createElement, Fragment, type ReactNode } from 'react'
import { expandAbbreviations, plainWords } from '../../lib/words'

/*
 * A small, safe Markdown renderer for docs/ reports. It builds React elements only:
 * every piece of text is a React child, so `<script>` and other HTML in a document
 * is shown as text and never parsed. Supported: headings, paragraphs, bullet and
 * numbered lists, fenced code, pipe tables, **bold**, *italic* and `code`.
 * Links and images are shown as their literal text (no href is ever produced).
 * Every piece of displayed text passes through plainWords (no underscores or dashes, long dates), keeping its edge spaces.
 */

/** plainWords for one fragment of a line: spaces at either edge are kept so neighbouring bold or code still reads right. */
export function plainText(text: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)
  if (!m || m[2] === '') return text
  return m[1] + expandAbbreviations(plainWords(m[2], false)) + m[3]
}

/** Sanitise a block of code line by line, keeping its indentation. */
function plainCode(body: string): string {
  return body.split('\n').map(plainText).join('\n')
}

type Heading = 'h3' | 'h4' | 'h5' | 'h6'
const HEADINGS: Heading[] = ['h3', 'h4', 'h5', 'h6']

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\s][^*\n]*\*)/

/** Bold, italic and inline code, as React elements. Everything else is plain text. */
export function renderInline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part === '') return null
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
      return <code key={i} className="rounded-sm bg-surface-2 px-1 font-mono text-xs">{plainText(part.slice(1, -1))}</code>
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__')))
      return <strong key={i} className="font-semibold">{plainText(part.slice(2, -2))}</strong>
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
      return <em key={i}>{plainText(part.slice(1, -1))}</em>
    return <Fragment key={i}>{plainText(part)}</Fragment>
  })
}

const BULLET = /^\s*[-*+]\s+(.*)$/
const ORDERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const FENCE = /^\s*```/
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

function isBlockStart(line: string): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    BULLET.test(line) ||
    ORDERED.test(line) ||
    (line.includes('|') && line.trim().startsWith('|'))
  )
}

export function renderMarkdown(source: string): ReactNode {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out: ReactNode[] = []
  let key = 0
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const k = key++

    if (line.trim() === '') {
      i++
      continue
    }

    if (FENCE.test(line)) {
      const body: string[] = []
      i++
      while (i < lines.length && !FENCE.test(lines[i])) {
        body.push(lines[i])
        i++
      }
      i++ // closing fence (or end of input)
      out.push(
        <pre key={k} className="overflow-x-auto rounded-md border border-line bg-surface-2 p-3 font-mono text-xs">
          <code>{plainCode(body.join('\n'))}</code>
        </pre>,
      )
      continue
    }

    const h = HEADING.exec(line)
    if (h) {
      const tag = HEADINGS[Math.min(h[1].length, 6) - 1]
      out.push(createElement(tag, { key: k, className: 'mt-3 text-base font-semibold text-ink' }, renderInline(h[2])))
      i++
      continue
    }

    if (line.includes('|') && line.trim().startsWith('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1])) {
      const header = splitRow(line)
      i += 2
      const body: string[][] = []
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        body.push(splitRow(lines[i]))
        i++
      }
      out.push(
        <div key={k} className="ledger-wrap">
          <table className="ledger" style={{ minWidth: 640, wordBreak: 'normal', overflowWrap: 'break-word' }}>
            <thead>
              <tr>
                {header.map((c, j) => (
                  <th key={j} scope="col" className="font-semibold" style={{ minWidth: "5rem" }}>
                    {renderInline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, ri) => (
                <tr key={ri}>
                  {header.map((_, j) => (
                    <td key={j} style={{ minWidth: "5rem" }}>
                      {renderInline(r[j] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    if (BULLET.test(line) || ORDERED.test(line)) {
      const ordered = ORDERED.test(line)
      const itemRe = ordered ? ORDERED : BULLET
      const items: ReactNode[] = []
      while (i < lines.length) {
        const m = itemRe.exec(lines[i])
        if (!m) break
        items.push(<li key={items.length}>{renderInline(m[1])}</li>)
        i++
      }
      out.push(
        ordered ? (
          <ol key={k} className="grid list-decimal gap-1 pl-6 text-sm">{items}</ol>
        ) : (
          <ul key={k} className="grid list-disc gap-1 pl-6 text-sm">{items}</ul>
        ),
      )
      continue
    }

    // Paragraph: consecutive lines until a blank line or another block.
    const para: string[] = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() !== '' && !isBlockStart(lines[i])) {
      para.push(lines[i].trim())
      i++
    }
    out.push(
      <p key={k} className="text-sm" style={{ overflowWrap: 'anywhere' }}>
        {renderInline(para.join(' '))}
      </p>,
    )
  }

  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" style={{ overflowWrap: 'anywhere' }}>{out}</div>
}
