/**
 * docs/ui/review-diff/review-diff.css 整份接進 app.css（review-diff.md 第 6 節；review.md 6.3 第 2 列：⓪ 拿掉 64ch）。
 * jsdom 不排版，驗每條宣告在各斷點下生效；實際寬度、對齊由瀏覽器看。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rules as app } from '../uat-fix-journey-ui/css'

const src = readFileSync(resolve(__dirname, '../../../../docs/ui/review-diff/review-diff.css'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule { media: string; selector: string; body: string }
function parse(s: string, media = ''): Rule[] {
  const out: Rule[] = []
  let at = 0
  while (at < s.length) {
    const open = s.indexOf('{', at)
    if (open < 0) break
    let depth = 1
    let end = open + 1
    for (; end < s.length && depth > 0; end++) depth += s[end] === '{' ? 1 : s[end] === '}' ? -1 : 0
    const head = s.slice(at, open).trim()
    const body = s.slice(open + 1, end - 1)
    if (head.startsWith('@media')) out.push(...parse(body, `${media} ${head}`))
    else for (const sel of splitTop(head)) out.push({ media, selector: sel, body })
    at = end
  }
  return out
}
/** 只在最外層的逗號切開（:is(a, b) 裡的不算） */
function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i <= s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (i === s.length || (s[i] === ',' && depth === 0)) {
      out.push(s.slice(from, i).trim())
      from = i + 1
    }
  }
  return out.filter(Boolean)
}
const applies = (media: string, w: number) =>
  !/prefers-|print/.test(media) &&
  [...media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? w >= Number(v) : w <= Number(v)))
function values(list: Rule[], w: number) {
  const out = new Map<string, string>()
  for (const r of list) {
    if (!applies(r.media, w)) continue
    for (const d of r.body.split(';').map((x) => x.trim()).filter(Boolean))
      out.set(`${r.selector} { ${d.slice(0, d.indexOf(':')).trim()}`, d.slice(d.indexOf(':') + 1).trim().replace(/\s+/g, ' '))
  }
  return out
}
const MSG_P = '.rv-changes > .msg p { max-width'

describe('app.css 照設計稿的樣式', () => {
  it.each([375, 640, 641, 1024, 1100, 1101, 1440])('%i：每個選擇器的宣告都有效', (w) => {
    const have = values(app, w)
    const wrong = [...values(parse(src), w)]
      .filter(([k, v]) => k !== MSG_P && have.get(k) !== v)
      .map(([k, v]) => `${k}: ${v}（現在 ${have.get(k) ?? '沒有'}）`)
    expect(wrong).toEqual([])
    expect(have.get('.rv-changes > .msg p { text-wrap')).toBe('pretty')
    expect(have.get(MSG_P)).toBeUndefined()
  })

  it('table.rv-diff 第一、二欄的舊寬度直接改掉，不留兩份', () => {
    const old = app.filter(
      (r) =>
        (r.selector === 'table.rv-diff th:first-child' && /width:\s*9em/.test(r.body)) ||
        (r.selector === 'table.rv-diff th:nth-child(2)' && /width:\s*6em/.test(r.body)),
    )
    expect(old).toEqual([])
  })
})
