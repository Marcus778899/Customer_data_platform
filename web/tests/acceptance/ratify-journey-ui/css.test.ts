/**
 * V-1～V-4、V-7、V-8、B3 的樣式（jsdom 不算版面，讀 app.css 原文並依斷點套用 @media；\r?\n 容許 CRLF）。
 * 宣告照抄 docs/ui/ratify-v0.5.0.md 1.1 與 docs/ui/audience-surge/surge.css。B1 在 export-records-ui/design.css。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SPEC = `
.sup-go .msg { padding: var(--space-3) var(--space-4); text-align: left; }
.sup-go > .msg { margin-bottom: var(--space-3); }
.sup-go .ex-unconfirmed { gap: var(--space-3); }
.sup-go .msg p { margin: 0; color: inherit; }
.sup-go .msg p + p { margin-top: var(--space-2); }
.rv-who > :is(.au-say, .cd-ref) + .au-say { margin-top: var(--space-4); padding-top: var(--space-4); border-top: 1px solid var(--color-border); }
.msg .mono.nw { display: inline-block; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.ferr, .err-text, .sdesc { text-wrap: pretty; }
.ex-notice .msg p + p { margin-top: var(--space-2); }
.msg.rv-note p + p { margin-top: var(--space-2); }
:is(.cnode, .node).many { align-items: stretch; }
.node .n-stat { display: flex; flex-wrap: wrap; column-gap: 4px; min-width: 0; max-width: 100%; overflow: visible; }
.node .n-stat > span { white-space: nowrap; }
`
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
const strip = (s: string) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '')
const app = parse(strip(readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8')))
const spec = parse(strip(SPEC))
const applies = (r: Rule, width: number) =>
  !/prefers-|print/.test(r.media) &&
  [...r.media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))
function values(rules: Rule[], width: number) {
  const out = new Map<string, string>()
  for (const r of rules) {
    if (!applies(r, width)) continue
    for (const sel of r.selectors)
      for (const d of r.body.split(';').map((x) => x.trim()).filter(Boolean))
        out.set(`${sel} { ${d.slice(0, d.indexOf(':')).trim()}`, d.slice(d.indexOf(':') + 1).trim().replace(/\s+/g, ' '))
  }
  return out
}

describe('app.css 照規格', () => {
  it.each([375, 768, 1024, 1440])('%i：每個選擇器的宣告都有效', (w) => {
    const have = values(app, w)
    const wrong = [...values(spec, w)].filter(([k, v]) => have.get(k) !== v).map(([k, v]) => `${k}: ${v}（現在 ${have.get(k) ?? '沒有'}）`)
    expect(wrong).toEqual([])
  })
})
