/**
 * canvas-card-ui：樣式規則（jsdom 不算版面，讀 app.css 原文）。docs/ui/audience-surge/surge.css 第 6 節（照抄進 app.css）。
 * 這些值決定「第 i 組出口 y = 76＋28i」對得到第 i 列，以及名稱不縮字。
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../../../src/styles/app.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '')
const body = (selector: RegExp) =>
  [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].split(',').some((s) => selector.test(s.trim()))).map((m) => m[2]).join(';')
const decl = (selector: RegExp, prop: string) =>
  [...body(selector).matchAll(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`, 'g'))].at(-1)?.[1]?.trim()

describe('.cnode.many：一組一列', () => {
  it('卡片內容靠上排、下緣不留內距', () => {
    expect(decl(/^\.cnode\.many$/, 'justify-content')).toBe('flex-start')
    expect(decl(/^\.cnode\.many$/, 'padding-bottom')).toBe('0')
  })
  it('節點名稱只佔一行', () => {
    expect(decl(/^\.cnode\.many\s+\.n-name$/, 'line-clamp')).toBe('1')
  })
  it('列高 28px、字級 --text-sm；組名區上緣 3px', () => {
    expect(decl(/^\.n-var$/, 'height')).toBe('28px')
    expect(decl(/^\.n-var$/, 'font-size')).toBe('var(--text-sm)')
    expect(decl(/^\.n-vars$/, 'margin')).toMatch(/^3px /)
  })
  it('長組名單行加「…」（不縮字、不換行），百分比不被擠掉', () => {
    const name = /^\.n-var\s*>\s*span:first-child$/
    expect(decl(name, 'white-space')).toBe('nowrap')
    expect(decl(name, 'text-overflow')).toBe('ellipsis')
    expect(decl(name, 'overflow')).toBe('hidden')
    expect(decl(name, 'min-width')).toBe('0')
    expect(decl(/^\.n-var\s*>\s*span:last-child$/, 'flex')).toBe('none')
  })
})

describe('.cnode.many.has-error：邊框變 2px 時組名列不下移（出口仍在 y = 76＋28i）', () => {
  it('上邊框＋上內距＋組名區上緣與沒有錯誤時相同（1＋10＋3 = 14px）', () => {
    const px = (v: string | undefined) => Number.parseFloat(v ?? '')
    // 只看這幾條規則會設的寫法：border／padding 簡寫與 -top 長寫、margin 簡寫
    const top = (selectors: RegExp[], props: RegExp) => {
      let out: number | undefined
      for (const sel of selectors) {
        for (const m of body(sel).matchAll(/(?:^|;)\s*([a-z-]+):\s*([^;]+)/g)) {
          if (!props.test(m[1])) continue
          const n = /(-?[\d.]+)(px)?/.exec(m[2].trim())
          if (n) out = px(n[1])
        }
      }
      return out
    }
    const card = [/^\.cnode$/, /^\.cnode\.has-error$/, /^\.cnode\.many$/, /^\.cnode(\.many)?\.has-error(\.many)?$/]
    const vars = [/^\.n-vars$/, /^\.cnode(\.many)?\.has-error(\.many)?\s+\.n-vars$/]
    const border = top(card, /^(border|border-width|border-top|border-top-width)$/)!
    const padding = top(card, /^(padding|padding-top)$/)!
    const margin = top(vars, /^(margin|margin-top)$/)!
    expect(border + padding + margin, `border ${border}、padding ${padding}、margin ${margin}`).toBe(14)
  })
})
