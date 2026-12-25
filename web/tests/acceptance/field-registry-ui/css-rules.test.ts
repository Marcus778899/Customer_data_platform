/**
 * field-registry-ui：樣式規則（驗收條件 5；jsdom 不算版面，讀 app.css 原文並依斷點套用 @media）。
 * 規格：docs/ui/audience/audience.css 第 0、5 節（照抄進 app.css）。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (name: string) => readFileSync(new URL(`../../../src/styles/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const raw = read('app.css')
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { media: string; selectors: string[]; body: string }
/** 選擇器清單只在括號外的逗號分開 */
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

/** 同一個選擇器在該寬度最後一次宣告的值；沒宣告回 ''（data URI 內的分號不切開） */
function at(width: number, selector: string, prop: string): string {
  let value = ''
  for (const r of rules) {
    if (!applies(r, width) || !r.selectors.includes(selector)) continue
    for (const m of r.body.matchAll(new RegExp(`(?:^|;)\\s*${prop}:\\s*(url\\("[^"]*"\\)|[^;]+)`, 'g'))) value = m[1].trim()
  }
  return value
}

const WIDTHS = [375, 768, 1024, 1440]
const WIDE = [768, 1024, 1440]
const SELECT = 'select:not([size]):not([multiple])'

describe('共用下拉箭頭（全站同一套）', () => {
  it.each(WIDTHS)('%i：拿掉瀏覽器箭頭、換成右側 chevron，留白不壓到字、不超出容器', (w) => {
    expect(at(w, SELECT, 'appearance')).toBe('none')
    expect(at(w, SELECT, 'padding-right')).toBe('36px')
    expect(at(w, SELECT, 'background-image')).toContain('data:image/svg+xml')
    expect(at(w, SELECT, 'background-repeat')).toBe('no-repeat')
    expect(at(w, SELECT, 'background-position')).toBe('right 12px center')
    expect(at(w, 'select', 'max-width')).toBe('100%')
    expect(at(w, 'select', 'text-overflow')).toBe('ellipsis')
  })

  it('停用的下拉只換底色（background-color），箭頭不被蓋掉', () => {
    expect(at(1440, 'select:disabled', 'background-color')).not.toBe('')
    expect(at(1440, 'select:disabled', 'background')).toBe('')
  })

  it('箭頭色等於 --color-text-muted，旁邊註明改 token 要同步', () => {
    const muted = /--color-text-muted:\s*#([0-9a-fA-F]{6})/.exec(read('tokens.css'))![1]
    const image = at(1440, SELECT, 'background-image')
    expect(image.toLowerCase()).toContain(`stroke='%23${muted.toLowerCase()}'`)
    const i = raw.indexOf('data:image/svg+xml')
    const near = (raw.slice(Math.max(0, i - 600), i + 600).match(/\/\*[\s\S]*?\*\//g) ?? []).join(' ')
    expect(near).toContain('--color-text-muted')
  })
})

describe('欄位管理版面', () => {
  it.each(WIDTHS)('%i：頁籤框內捲動、代碼可斷行、待確認區與動作鈕都顯示', (w) => {
    expect(at(w, '.fm-tabs', 'display')).toBe('flex')
    expect(at(w, '.fm-tabs', 'overflow-x')).toBe('auto')
    expect(at(w, '.fm-code', 'overflow-wrap')).toBe('anywhere')
    expect(at(w, '.fm-act', 'display')).toBe('flex')
    for (const s of ['.fm-new', '.fm-act', '.fm-tabs', '.nav .nav-h']) expect(at(w, s, 'display')).not.toBe('none')
  })

  it('375：待確認項目、對話框兩欄改單欄；動作鈕換行靠左、撐滿', () => {
    expect(at(375, '.fm-new li', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(at(375, '.dlg .two', 'grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(at(375, '.fm-act .btn', 'flex')).toBe('1')
    expect(at(375, '.fm-act', 'flex-wrap')).toBe('wrap')
    expect(at(375, 'table.fm-list.stack td .fm-act', 'justify-content')).toBe('flex-start')
    expect(at(375, '.dlg-actions:has(> :nth-child(3))', 'flex-direction')).toBe('column-reverse')
  })

  it('375：表頭移出畫面、每格用 data-label 顯示欄名；屬性入口點擊區 44px', () => {
    expect(at(375, 'table.stack thead', 'position')).toBe('absolute')
    expect(at(375, 'table.stack td', 'display')).toBe('block')
    expect(at(375, 'table.stack td[data-label]::before', 'content')).toContain('data-label')
    expect(at(375, '.fm-more', 'min-height')).toBe('44px')
    expect(at(375, '.fm-more', 'display')).toBe('inline-flex')
  })

  it.each(WIDE)('%i：兩欄版面、清單動作鈕不換行', (w) => {
    expect(at(w, '.fm-new li', 'grid-template-columns')).toBe('minmax(0, 1fr) auto')
    expect(at(w, '.dlg .two', 'grid-template-columns')).toBe('repeat(2, minmax(0, 1fr))')
    expect(at(w, '.fm-list .fm-act', 'flex-wrap')).toBe('nowrap')
    expect(at(w, 'table.stack thead', 'position')).not.toBe('absolute')
  })
})
