/**
 * canvas-message-type-ui：樣式規則（驗收條件 7；jsdom 不算版面，讀 app.css 原文）。
 * 規格：docs/ui/suppression/suppression.css 第 7～9 節（照抄進 app.css）。真實排版（四種寬度）由 uat 目視。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { media: string; selectors: string[]; body: string }
function parse(src: string, media = ''): Rule[] {
  const out: Rule[] = []
  let at = 0
  while (at < src.length) {
    const open = src.indexOf('{', at)
    if (open < 0) break
    let depth = 1
    let end = open + 1
    for (; end < src.length && depth > 0; end++) depth += src[end] === '{' ? 1 : src[end] === '}' ? -1 : 0
    const head = src.slice(at, open).replace(/^[^{}]*;\s*(?=[^"']*$)/, '').trim()
    const body = src.slice(open + 1, end - 1)
    if (head.startsWith('@media')) out.push(...parse(body, `${media} ${head}`))
    else if (!head.startsWith('@')) out.push({ media, selectors: head.split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, ' ')), body })
    at = end
  }
  return out
}
const rules = parse(css)
const applies = (r: Rule, width: number) =>
  !/prefers-|print/.test(r.media) &&
  [...r.media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))
function at(width: number, selector: string, prop: string): string {
  let value = ''
  for (const r of rules) {
    if (!applies(r, width) || !r.selectors.includes(selector)) continue
    for (const m of r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`, 'g'))) value = m[1].trim()
  }
  return value
}

describe('交易通知清單與記號的版面', () => {
  it('375：清單一欄；768 以上兩欄', () => {
    expect(at(375, '.txn-box li', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    for (const w of [768, 1024, 1440]) expect(at(w, '.txn-box li', 'grid-template-columns')).toBe('5.5em minmax(0, 1fr)')
  })
  it.each([375, 768, 1024, 1440])('%i：長名稱可換行；對話框內清單超過高度在框內捲', (w) => {
    expect(at(w, '.txn-box li b', 'overflow-wrap')).toBe('anywhere')
    expect(at(w, '.dlg .txn-box ul', 'max-height')).toBe('320px')
    expect(at(w, '.dlg .txn-box ul', 'overflow-y')).toBe('auto')
  })
  it('交易通知類別字是藍底；未發送步驟與節點有自己的樣式', () => {
    expect(at(1440, '.n-cat.txn', 'background')).toBe('var(--color-info-bg)')
    expect(at(1440, '.trace-page .step.unsent .slab', 'background')).toBe('var(--color-neutral-fg)')
    expect(at(1440, '.node.unsent', 'border-color')).toBe('var(--color-neutral-fg)')
  })
})
