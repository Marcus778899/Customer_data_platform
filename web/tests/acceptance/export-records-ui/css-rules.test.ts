/**
 * 樣式規則（jsdom 不算版面，讀 app.css 原文並依斷點套用 @media）。
 * design.css = docs/ui/export/export.css 的快照，照抄進 app.css；實際版面留 uat。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const load = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '')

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
const app = parse(load('../../../src/styles/app.css'))
const design = parse(load('./design.css'))
const applies = (r: Rule, width: number) =>
  !/prefers-|print/.test(r.media) &&
  [...r.media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))
const decls = (body: string) =>
  body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim().replace(/\s+/g, ' ')])
function values(rules: Rule[], width: number) {
  const out = new Map<string, string>()
  for (const r of rules) {
    if (!applies(r, width)) continue
    for (const sel of r.selectors) for (const [p, v] of decls(r.body)) out.set(`${sel} { ${p}`, v)
  }
  return out
}

describe('export.css 照抄進 app.css', () => {
  it.each([375, 640, 641, 768, 900, 901, 1024, 1100, 1101, 1440])('%i：每個選擇器的宣告跟設計一致（含斷點下的顯示與隱藏）', (w) => {
    const have = values(app, w)
    const wrong = [...values(design, w)].filter(([k, v]) => have.get(k) !== v).map(([k, v]) => `${k}: ${v}（現在 ${have.get(k) ?? '沒有'}）`)
    expect(wrong).toEqual([])
  })

  it('減少動態時勾選列不做轉場', () => {
    const rule = app.filter((r) => /prefers-reduced-motion/.test(r.media) && r.selectors.includes('label.ex-row'))
    expect(rule.some((r) => /transition:\s*none/.test(r.body))).toBe(true)
  })
})
