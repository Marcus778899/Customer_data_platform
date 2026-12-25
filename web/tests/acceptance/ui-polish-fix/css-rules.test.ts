/**
 * ui-polish-fix：樣式規則（jsdom 不算版面，讀 app.css 原文，依斷點套用 @media）。
 * 規格：docs/ui/audience/audience.css 第 7 節（本輪修正）。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule {
  media: string
  selectors: string[]
  body: string
}
function parse(src: string, media = ''): Rule[] {
  const out: Rule[] = []
  let at = 0
  while (at < src.length) {
    const open = src.indexOf('{', at)
    if (open < 0) break
    let depth = 1
    let end = open + 1
    for (; end < src.length && depth > 0; end++) depth += src[end] === '{' ? 1 : src[end] === '}' ? -1 : 0
    const head = src.slice(at, open).replace(/^[^{}]*;/, '').trim()
    const body = src.slice(open + 1, end - 1)
    if (head.startsWith('@media')) out.push(...parse(body, `${media} ${head}`))
    else if (!head.startsWith('@')) out.push({ media, selectors: head.split(',').map((s) => s.trim().replace(/\s+/g, ' ')), body })
    at = end
  }
  return out
}
const rules = parse(css)

/** 視窗寬 width 時這條規則是否生效（只看 min-width／max-width；減少動態等偏好視為未開） */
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

describe('審核頁標頭（兩鈕同排同高、原因整行）', () => {
  it.each(WIDTHS)('%i：按鈕列不直排、原因不隱藏', (w) => {
    expect(at(w, '.jh-acts', 'display')).toBe('flex')
    expect(at(w, '.jh-acts', 'flex-direction')).not.toContain('column')
    expect(at(w, '.jh-why', 'display')).not.toBe('none')
  })
  it('原因文字末行不留孤字', () => {
    expect(at(1440, '.jh-why', 'text-wrap')).toBe('pretty')
  })
})

describe('#351 孤字與分隔點', () => {
  it.each(WIDTHS)('%i：對話框說明 text-wrap: pretty、標題 balance', (w) => {
    expect(at(w, '.dlg p', 'text-wrap')).toBe('pretty')
    expect(at(w, '.dlg-title', 'text-wrap')).toBe('balance')
  })
  it('「・」接在前一項後面（不放在項目前面）', () => {
    expect(at(375, '.meta2 li:not(:last-child)::after', 'content')).toContain('・')
    expect(at(375, '.meta2 li', 'display')).toMatch(/^inline/)
    expect(at(375, '.meta2', 'flex-wrap')).toBe('wrap')
    for (const r of rules.filter((x) => x.selectors.some((s) => s.includes('.meta2') && s.includes('::before')))) expect(r.body).not.toContain('・')
  })
})

describe('#356 欄位代碼不在字中間斷', () => {
  it.each(WIDTHS)('%i：.path 只在斷行點換行', (w) => {
    expect(at(w, '.path', 'word-break')).toBe('normal')
    expect(at(w, '.path', 'overflow-wrap')).toBe('break-word')
  })
  it.each(WIDTHS)('%i：識別碼表的類型欄不換行', (w) => {
    expect(at(w, 'table.idt td:first-child', 'white-space')).toBe('nowrap')
  })
})

describe('#361 出口名與畫布底列', () => {
  it.each([1024, 1440])('%i：出口名在圓點右側、最寬 52px、超過用「…」', (w) => {
    expect(at(w, '.port-tag', 'position')).toBe('absolute')
    expect(at(w, '.port-tag', 'left')).toMatch(/^calc\(\s*50%\s*\+\s*\d+px\s*\)$/)
    const max = /^(\d+)px$/.exec(at(w, '.port-tag', 'max-width'))
    expect(Number(max?.[1])).toBeLessThanOrEqual(52)
    expect(at(w, '.port-tag', 'overflow')).toBe('hidden')
    expect(at(w, '.port-tag', 'text-overflow')).toBe('ellipsis')
    expect(at(w, '.port-tag', 'white-space')).toBe('nowrap')
    expect(at(w, '.port-tag', 'display')).not.toBe('none')
  })
  it.each([768, 1024, 1440])('%i：底列顯示，縮放列不再浮在圖上', (w) => {
    expect(at(w, '.cv-foot', 'display')).toBe('flex')
    expect(at(w, '.cv-foot .zoombar', 'position')).toBe('static')
  })
  it('375：底列隱藏', () => {
    expect(at(375, '.cv-foot', 'display')).toBe('none')
  })
})
