// @vitest-environment jsdom
/** 樣式：勾選頁用到的固定底部人數與勾選列，在四個寬度下的顯示規則（實際版面留 uat）。 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mainEl, ready, resetAll } from './fixtures'

afterEach(resetAll)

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
    else if (!head.startsWith('@')) out.push({ media, selectors: head.split(/,(?![^()]*\))/).map((s) => s.trim()), body })
    at = end
  }
  return out
}
const css = () =>
  parse(readFileSync(resolve(__dirname, '../../../src/styles/app.css'), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, ''))
const applies = (r: Rule, width: number) =>
  !/prefers-|print/.test(r.media) &&
  [...r.media.matchAll(/(min|max)-width:\s*(\d+)px/g)].every(([, k, v]) => (k === 'min' ? width >= Number(v) : width <= Number(v)))
/** 依順序套用到這個元素身上的 display */
function display(el: Element, width: number) {
  let out = ''
  for (const r of css()) {
    if (!applies(r, width)) continue
    if (!r.selectors.some((s) => { try { return el.matches(s) } catch { return false } })) continue
    const m = /(?:^|;)\s*display:\s*([^;!]+)/.exec(r.body)
    if (m) out = m[1].trim()
  }
  return out
}

describe('375、768、1024 固定底部人數；1440 不顯示', () => {
  it.each([[375, true], [768, true], [1024, true], [1440, false]])('%i', async (width, shown) => {
    await ready()
    const dock = mainEl().querySelector('.au-dock')!
    expect(dock).toBeTruthy()
    expect(display(dock, width) !== 'none').toBe(shown)
  })

  it('勾選列、白話句用設計稿的樣式（export.css 已在 app.css）', async () => {
    await ready()
    for (const sel of ['.ex-src', '.ex-pick', '.ex-box', 'label.ex-row > input[type="checkbox"]', '.au-side .ex-wf', '.ex-head li']) {
      expect(mainEl().querySelector(sel), sel).toBeTruthy()
    }
  })
})
