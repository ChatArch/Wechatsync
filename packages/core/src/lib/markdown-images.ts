export interface MarkdownImageMatch {
  full: string
  alt: string
  src: string
}

/** Replace fenced code block characters with spaces while preserving offsets. */
export function maskFencedCodeBlocks(markdown: string): string {
  const lines = markdown.match(/[^\n]*(?:\n|$)/g) || []
  let fenceChar = ''
  let fenceLength = 0

  return lines.map((line) => {
    const body = line.replace(/[\r\n]+$/, '')
    if (!fenceChar) {
      const opening = body.match(/^ {0,3}(`{3,}|~{3,})/)
      if (!opening) return line
      fenceChar = opening[1][0]
      fenceLength = opening[1].length
      return line.replace(/[^\r\n]/g, ' ')
    }

    const closing = new RegExp(`^ {0,3}${fenceChar}{${fenceLength},}\\s*$`).test(body)
    const masked = line.replace(/[^\r\n]/g, ' ')
    if (closing) {
      fenceChar = ''
      fenceLength = 0
    }
    return masked
  }).join('')
}

/**
 * 解析 Markdown 图片语法，支持可选标题和括号 URL。
 * Fenced code blocks are ignored while source offsets remain stable.
 */
export function parseMarkdownImages(markdown: string): MarkdownImageMatch[] {
  const searchable = maskFencedCodeBlocks(markdown)
  const results: MarkdownImageMatch[] = []
  const len = searchable.length
  let i = 0

  const findClosingBracket = (start: number): number => {
    for (let j = start; j < len; j++) {
      const ch = searchable[j]
      if (ch === '\\') {
        j++
        continue
      }
      if (ch === ']') return j
    }
    return -1
  }

  while (i < len) {
    const start = searchable.indexOf('![', i)
    if (start === -1) break

    const altStart = start + 2
    const altEnd = findClosingBracket(altStart)
    if (altEnd === -1 || searchable[altEnd + 1] !== '(') {
      i = altStart
      continue
    }

    let k = altEnd + 2
    while (k < len && /\s/.test(searchable[k])) k++

    let url = ''
    if (searchable[k] === '<') {
      const close = searchable.indexOf('>', k + 1)
      if (close === -1) {
        i = altEnd + 1
        continue
      }
      url = searchable.slice(k + 1, close)
      k = close + 1
    } else {
      const urlStart = k
      let depth = 0
      while (k < len) {
        const ch = searchable[k]
        if (ch === '\\') {
          k += 2
          continue
        }
        if (ch === '(') {
          depth++
        } else if (ch === ')') {
          if (depth === 0) break
          depth--
        } else if (/\s/.test(ch) && depth === 0) {
          break
        }
        k++
      }
      url = searchable.slice(urlStart, k)
    }

    if (!url) {
      i = altEnd + 1
      continue
    }

    while (k < len && /\s/.test(searchable[k])) k++

    if (k < len && (searchable[k] === '"' || searchable[k] === '\'')) {
      const quote = searchable[k]
      k++
      while (k < len) {
        const ch = searchable[k]
        if (ch === '\\') {
          k += 2
          continue
        }
        if (ch === quote) {
          k++
          break
        }
        k++
      }
      while (k < len && /\s/.test(searchable[k])) k++
    } else if (k < len && searchable[k] === '(') {
      k++
      while (k < len) {
        const ch = searchable[k]
        if (ch === '\\') {
          k += 2
          continue
        }
        if (ch === ')') {
          k++
          break
        }
        k++
      }
      while (k < len && /\s/.test(searchable[k])) k++
    }

    if (searchable[k] !== ')') {
      i = altEnd + 1
      continue
    }

    const full = markdown.slice(start, k + 1)
    const alt = markdown.slice(altStart, altEnd)
    results.push({ full, alt, src: url })
    i = k + 1
  }

  return results
}
