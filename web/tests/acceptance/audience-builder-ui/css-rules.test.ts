/**
 * audience-builder-ui：樣式規則（驗收條件 6；jsdom 不算版面，讀 app.css 原文並依斷點套用 @media）。
 * 規格：docs/ui/audience/audience.css 第 1～4 節（照抄進 app.css）。沒有水平捲動仍須以瀏覽器四種寬度實測。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { media: string; selectors: string[]; body: string }
const splitSelectors = (head: string) => head.split(/,(?![^()]*\))/).map((s) => s.trim().replace(/\s+/g, ' '))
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
    else if (!head.startsWith('@')) out.push({ media, selectors: splitSelectors(head), body })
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
    for (const m of r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}:\\s*(url\\("[^"]*"\\)|[^;]+)`, 'g'))) value = m[1].trim()
  }
  return value
}

describe('受眾版面的斷點', () => {
  it.each([375, 768, 1024])('%i：編輯頁單欄、人數欄不黏住、底部固定列顯示', (w) => {
    expect(at(w, '.au-ed', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(at(w, '.au-side', 'position')).toBe('static')
    expect(at(w, '.au-dock', 'display')).toBe('flex')
    expect(at(w, '.au-dock', 'position')).toBe('sticky')
    expect(at(w, '.au-dock', 'bottom')).toBe('0')
  })

  it('1440：左條件右人數兩欄、人數欄黏住、底部列隱藏', () => {
    expect(at(1440, '.au-ed', 'grid-template-columns')).toBe('minmax(0, 1fr) 380px')
    expect(at(1440, '.au-side', 'position')).toBe('sticky')
    expect(at(1440, '.au-dock', 'display')).toBe('none')
  })

  it('375：名稱與說明單欄、句子改成表單、點擊區 44px、輸入撐滿不溢出', () => {
    expect(at(375, '.au-meta', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(at(375, '.cs', 'flex-direction')).toBe('column')
    expect(at(375, '.cs-p', 'grid-template-columns')).toBe('4.5em minmax(0, 1fr)')
    expect(at(375, '.cs-w.wide', 'display')).toBe('none')
    expect(at(375, '.cs input.t', 'width')).toBe('100%')
    expect(at(375, '.btn.cd-x', 'width')).toBe('44px')
    expect(at(375, '.btn.sm', 'min-height')).toBe('44px')
    expect(at(375, '.cs .chip', 'min-height')).toBe('44px')
    expect(at(375, '.cd-body', 'grid-column')).toBe('1 / -1')
    expect(at(375, '.au-ed', 'grid-template-columns')).toBe('minmax(0, 1fr)')
  })

  it.each([768, 1024, 1440])('%i：名稱與說明兩欄、句子橫排換行、列表欄寬固定', (w) => {
    expect(at(w, '.au-meta', 'grid-template-columns')).toBe('minmax(0, 2fr) minmax(0, 3fr)')
    expect(at(w, '.cs', 'flex-wrap')).toBe('wrap')
    expect(at(w, '.cs', 'flex-direction')).not.toBe('column')
    expect(at(w, 'table.au-list th:nth-child(2)', 'width')).toBe('140px')
  })

  it.each([375, 768, 1024, 1440])('%i：白話句兩行截斷、長字可縮', (w) => {
    expect(at(w, '.au-sub', '-webkit-line-clamp')).toBe('2')
    expect(at(w, '.au-sub', 'overflow')).toBe('hidden')
    expect(at(w, 'table.au-list', 'table-layout')).toBe('fixed')
    expect(at(w, '.cs-p', 'max-width')).toBe('100%')
  })

  it('尊重 prefers-reduced-motion：計算中的轉圈停掉', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.ct-busy::before\s*\{\s*animation:\s*none/)
  })
})
