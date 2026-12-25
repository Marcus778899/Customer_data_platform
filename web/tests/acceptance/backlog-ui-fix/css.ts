/** backlog-ui-fix 的樣式規則檢查（jsdom 不算版面，改讀 app.css 原文；\r?\n 容許 Windows checkout 的 CRLF）。 */
import { readFileSync } from 'node:fs'

export const css = readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '')

export interface Block { query: string; body: string }

/** 取出所有（不含巢狀的）@media 區塊與扣掉它們之後的頂層樣式 */
export function split(src: string): { media: Block[]; top: string } {
  const media: Block[] = []
  let top = ''
  let i = 0
  while (i < src.length) {
    const at = src.indexOf('@media', i)
    if (at < 0) { top += src.slice(i); break }
    top += src.slice(i, at)
    const open = src.indexOf('{', at)
    let depth = 1
    let j = open + 1
    while (j < src.length && depth > 0) {
      if (src[j] === '{') depth++
      else if (src[j] === '}') depth--
      j++
    }
    media.push({ query: src.slice(at + 6, open).trim(), body: src.slice(open + 1, j - 1) })
    i = j
  }
  return { media, top }
}

export const rules = (src: string, selector: RegExp): string[] =>
  [...src.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => m[1].split(',').some((s) => selector.test(s.trim().replace(/\s+/g, ' '))))
    .map((m) => m[2])

export const decl = (body: string, prop: string): string | null => new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim() ?? null
