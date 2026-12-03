'use client'

import { Fragment, memo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import type { LanguageCode } from '../i18n'
import { looksLikeRawFilenameOrPath } from '../lib/knowledgeDesk'
import type { KnowledgeContentSection } from '../types/database'

function isSafeHttpUrl(url: string): boolean {
  const clean = url.trim()
  return /^https?:\/\//i.test(clean) && clean.length <= 1500
}

function getNeutralVisualLabel(lang: LanguageCode = 'en'): string {
  if (lang === 'sw') return 'Picha ya maelezo'
  if (lang === 'es') return 'Imagen ilustrativa'
  return 'Editorial visual'
}

function EditorialInlineFigure({
  src,
  alt,
  caption,
}: {
  src: string
  alt: string
  caption?: string
}) {
  const [failed, setFailed] = useState(false)
  if (failed) return null

  return (
    <figure className="my-5 w-full max-w-full overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5]">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-h-[480px] w-full bg-[#F3EFE6] object-contain"
      />
      {caption && (
        <figcaption className="border-t border-[#E6DFD3] bg-[#FAF8F5] px-4 py-2 font-sans text-xs text-[#57534E]">
          {caption}
        </figcaption>
      )}
    </figure>
  )
}

/**
 * Safe inline Markdown tokenizer: supports **bold**, *italic*, `code`, and [label](https://...).
 * Zero dangerouslySetInnerHTML — every node is a typed React element.
 */
function renderInlineTokens(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const pattern =
    /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let tokenIdx = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }

    if (match[2] && match[3] && isSafeHttpUrl(match[3])) {
      nodes.push(
        <a
          key={`${keyPrefix}-lnk-${tokenIdx}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-baseline gap-0.5 font-semibold text-[#B85D19] underline decoration-[#B85D19]/50 underline-offset-2 transition hover:text-[#9E4D12]"
        >
          <span>{match[2]}</span>
          <ExternalLink size={11} className="inline shrink-0 self-center" />
        </a>,
      )
    } else if (match[4]) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${tokenIdx}`}
          className="font-semibold text-[#1C1917]"
        >
          {match[4]}
        </strong>,
      )
    } else if (match[5]) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${tokenIdx}`}
          className="rounded border border-[#E6DFD3] bg-[#F3EFE6] px-1.5 py-0.5 font-mono text-[0.85em] text-[#1C1917]"
        >
          {match[5]}
        </code>,
      )
    } else if (match[6]) {
      nodes.push(
        <em key={`${keyPrefix}-i-${tokenIdx}`} className="italic">
          {match[6]}
        </em>,
      )
    }

    lastIndex = pattern.lastIndex
    tokenIdx += 1
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }

  return nodes
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false
  const cells = parseTableRow(trimmed)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

interface KnowledgeRichBodyProps {
  bodyContent?: string | null
  fallbackSections?: KnowledgeContentSection[]
  articleTitle?: string
  excludeImageUrl?: string | null
  lang?: LanguageCode
}

/**
 * Classic warm-parchment freeform Markdown renderer for Knowledge Desk articles.
 * Supports H2, H3, bold, italic, inline code, links, bullet & numbered lists,
 * blockquotes, tables, inline images ![caption](url), and clean legacy section fallback.
 * Automatically suppresses raw filenames/paths from image captions and alt attributes.
 */
const KnowledgeRichBody = memo(function KnowledgeRichBody({
  bodyContent,
  fallbackSections = [],
  articleTitle,
  excludeImageUrl = null,
  lang = 'en',
}: KnowledgeRichBodyProps) {
  const cleanBody = (bodyContent || '').replace(/\r\n/g, '\n').trim()
  const neutralVisual = getNeutralVisualLabel(lang)

  if (!cleanBody && fallbackSections.length > 0) {
    return (
      <div className="space-y-8">
        {fallbackSections.map((section, idx) => (
          <section
            key={`${section.heading}-${idx}`}
            className="w-full max-w-full min-w-0 space-y-3"
          >
            <h2 className="font-display break-words text-xl font-medium text-[#1C1917] sm:text-2xl">
              {section.heading}
            </h2>
            {section.body && (
              <p className="break-words font-sans text-[15px] leading-relaxed text-[#292524] sm:text-base">
                {renderInlineTokens(section.body, `sec-${idx}`)}
              </p>
            )}
            {section.steps && section.steps.length > 0 && (
              <ol className="mt-3 space-y-2.5">
                {section.steps.map((step, sIdx) => (
                  <li
                    key={`${idx}-step-${sIdx}`}
                    className="flex min-w-0 items-start gap-3 rounded-xl border border-[#E6DFD3] bg-white px-4 py-3 text-sm leading-relaxed text-[#292524]"
                  >
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] font-mono text-[11px] font-semibold text-[#B85D19] tabular-nums">
                      {sIdx + 1}
                    </span>
                    <span className="min-w-0 flex-1 break-words">
                      {renderInlineTokens(step, `sec-${idx}-st-${sIdx}`)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {section.callout && (
              <aside className="mt-3 rounded-xl border-l-2 border-[#B85D19] bg-[#FBF7F0] px-4 py-3.5 text-xs leading-relaxed text-[#44403C] sm:text-sm">
                <p className="break-words">
                  {renderInlineTokens(section.callout, `sec-${idx}-co`)}
                </p>
              </aside>
            )}
          </section>
        ))}
      </div>
    )
  }

  const lines = cleanBody.split('\n')
  const blocks: React.ReactNode[] = []
  let i = 0
  let blockKey = 0
  let skippedPromotedImage = false

  while (i < lines.length) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="border-[#E6DFD3]" />)
      i += 1
      continue
    }

    // Standalone inline image: ![caption](https://...)
    const imgMatch = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(trimmed)
    if (imgMatch && isSafeHttpUrl(imgMatch[2])) {
      const imgUrl = imgMatch[2].trim()
      if (excludeImageUrl && !skippedPromotedImage && imgUrl === excludeImageUrl) {
        skippedPromotedImage = true
        i += 1
        continue
      }
      const rawAlt = imgMatch[1].trim()
      const cleanCaption =
        rawAlt && !looksLikeRawFilenameOrPath(rawAlt) ? rawAlt : undefined
      const safeAlt =
        cleanCaption ||
        (articleTitle ? `${articleTitle} — ${neutralVisual}` : neutralVisual)

      blocks.push(
        <EditorialInlineFigure
          key={`img-${blockKey++}`}
          src={imgUrl}
          alt={safeAlt}
          caption={cleanCaption}
        />,
      )
      i += 1
      continue
    }

    // Headings (H2 / H3)
    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3
          key={`h3-${blockKey++}`}
          className="pt-2 font-display break-words text-lg font-medium text-[#1C1917] sm:text-xl"
        >
          {renderInlineTokens(trimmed.slice(4).trim(), `h3-${blockKey}`)}
        </h3>,
      )
      i += 1
      continue
    }
    if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
      const text = trimmed.startsWith('## ')
        ? trimmed.slice(3).trim()
        : trimmed.slice(2).trim()
      blocks.push(
        <h2
          key={`h2-${blockKey++}`}
          className="pt-3 font-display break-words text-xl font-medium text-[#1C1917] sm:text-2xl"
        >
          {renderInlineTokens(text, `h2-${blockKey}`)}
        </h2>,
      )
      i += 1
      continue
    }

    // Blockquote / Advisory Callout (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i += 1
      }
      blocks.push(
        <blockquote
          key={`bq-${blockKey++}`}
          className="rounded-xl border border-[#DFC9A4] border-l-4 border-l-[#B85D19] bg-[#FBF7F0] px-4 py-3.5 text-sm leading-relaxed text-[#44403C]"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx} className={qIdx > 0 ? 'mt-2 break-words' : 'break-words'}>
              {renderInlineTokens(ql, `bq-${blockKey}-${qIdx}`)}
            </p>
          ))}
        </blockquote>,
      )
      continue
    }

    // Markdown Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseTableRow(lines[i]))
        i += 1
      }
      blocks.push(
        <div
          key={`tbl-${blockKey++}`}
          className="w-full max-w-full overflow-x-auto rounded-xl border border-[#DDD4C4] bg-white"
        >
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#DDD4C4] bg-[#F3EFE6]">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3.5 py-2.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]"
                  >
                    {renderInlineTokens(h, `th-${blockKey}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEAE0]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="align-top">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3.5 py-2.5 text-[#292524]"
                    >
                      {renderInlineTokens(row[cIdx] ?? '', `td-${blockKey}-${rIdx}-${cIdx}`)}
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

    // Ordered List (1. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i += 1
      }
      blocks.push(
        <ol key={`ol-${blockKey++}`} className="space-y-2.5">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex min-w-0 items-start gap-3 rounded-xl border border-[#E6DFD3] bg-white px-4 py-3 text-sm leading-relaxed text-[#292524]"
            >
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] font-mono text-[11px] font-semibold text-[#B85D19] tabular-nums">
                {idx + 1}
              </span>
              <span className="min-w-0 flex-1 break-words">
                {renderInlineTokens(item, `ol-${blockKey}-${idx}`)}
              </span>
            </li>
          ))}
        </ol>,
      )
      continue
    }

    // Unordered Bullet List (- ... or * ...)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''))
        i += 1
      }
      blocks.push(
        <ul key={`ul-${blockKey++}`} className="space-y-2 pl-1">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="flex min-w-0 items-start gap-2.5 text-[15px] leading-relaxed text-[#292524] sm:text-base"
            >
              <span
                aria-hidden="true"
                className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B85D19]"
              />
              <span className="min-w-0 flex-1 break-words">
                {renderInlineTokens(item, `ul-${blockKey}-${idx}`)}
              </span>
            </li>
          ))}
        </ul>,
      )
      continue
    }

    // Standard Paragraph (collect consecutive plain lines)
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('>') &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^!\[[^\]]*\]\(https?:\/\/[^\s)]+\)$/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim())
      i += 1
    }

    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className="w-full max-w-full break-words font-sans text-[15px] leading-relaxed text-[#292524] sm:text-base"
      >
        {paraLines.map((pl, pIdx) => (
          <Fragment key={pIdx}>
            {pIdx > 0 && ' '}
            {renderInlineTokens(pl, `p-${blockKey}-${pIdx}`)}
          </Fragment>
        ))}
      </p>,
    )
  }

  return <div className="w-full max-w-full min-w-0 space-y-4">{blocks}</div>
})

export default KnowledgeRichBody
