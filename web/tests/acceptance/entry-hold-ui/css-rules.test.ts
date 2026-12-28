/**
 * entry-hold-ui：樣式規則（驗收條件 7；jsdom 不算版面，讀 app.css 原文並依斷點套用 @media）。
 * 規格：docs/ui/audience-surge/surge.css 第 1～5 節（照抄進 app.css）。真實排版（四種寬度沒有水平捲動）由 uat 目視。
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
/** 同一個選擇器在該寬度最後一次宣告的值；沒宣告回 '' */
function at(width: number, selector: string, prop: string): string {
  let value = ''
  for (const r of rules) {
    if (!applies(r, width) || !r.selectors.includes(selector)) continue
    for (const m of r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`, 'g'))) value = m[1].trim()
  }
  return value
}

const WIDTHS = [375, 768, 1024, 1440]

describe('等待放行版面', () => {
  it.each(WIDTHS)('%i：卡片、按鈕列、提示條都不被藏起來', (w) => {
    expect(at(w, '.hold', 'display')).toBe('grid')
    expect(at(w, '.hold-act', 'display')).toBe('flex')
    expect(at(w, '.hold-bar', 'display')).toBe('grid')
    expect(at(w, '.hold-bar .acts', 'display')).toBe('flex')
    for (const s of ['.hold-n', '.hold-act', '.hold-bar', '.nav-cnt']) expect(at(w, s, 'display'), s).not.toBe('none')
  })

  it('卡片欄位：1440 三欄、1024／768 兩欄（按鈕到底部橫排）、375 單欄', () => {
    expect(at(1440, '.hold', 'grid-template-columns')).toBe('260px minmax(0, 1fr) auto')
    expect(at(1440, '.hold-act', 'flex-direction')).toBe('column')
    for (const w of [768, 1024]) {
      expect(at(w, '.hold', 'grid-template-columns')).toBe('248px minmax(0, 1fr)')
      expect(at(w, '.hold-act', 'flex-direction')).toBe('row')
      expect(at(w, '.hold-act', 'grid-column')).toBe('1 / -1')
    }
    expect(at(375, '.hold', 'grid-template-columns')).toBe('minmax(0, 1fr)')
  })

  it('375：控制項 ≥44px、提示條按鈕換到下一行、對話框人數單欄', () => {
    expect(at(375, '.hold-act .btn', 'min-height')).toBe('var(--touch-target)')
    expect(at(375, '.hold-bar .acts .btn', 'min-height')).toBe('var(--touch-target)')
    expect(at(375, '.hold-bar .acts', 'grid-column')).toBe('1 / -1')
    expect(at(375, '.hold-sum', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(at(375, '.wont', 'grid-template-columns')).toBe('minmax(0, 1fr)')
  })

  it('待處理數：窄螢幕在「選單」鈕上（頂列顯示）、寬螢幕在側欄（頂列隱藏）；圖示側欄疊在右上角', () => {
    for (const w of [375, 768, 1024]) {
      expect(at(w, '.top', 'display')).toBe('flex')
      expect(at(w, '.side', 'display')).toBe('none')
    }
    expect(at(1440, '.top', 'display')).toBe('none')
    expect(at(1440, '.side', 'display')).toBe('flex')
    expect(at(1440, '.shell.rail .nav-cnt', 'position')).toBe('absolute')
    expect(at(1440, '.rail .side .nav-cnt', 'display')).not.toBe('none')
  })

  it('取消的那塊是黃底', () => {
    expect(at(1440, '.wont.lost', 'background')).toBe('var(--color-warning-bg)')
  })
})
