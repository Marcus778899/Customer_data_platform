// @vitest-environment jsdom
/**
 * F-24（欄位管理讀取中與讀完同高同寬）、F-31（受眾列表人數回來時列高不變）。
 * jsdom 量不到版面，只驗會造成高度差的樣式規則；以下要靠瀏覽器截圖量尺寸確認：
 *   F-24 讀取中與讀完的列高、「用在」欄寬（375～1440）；F-31 計算中變成數字前後的列高。
 */
import { cleanup, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import * as fields from '../field-registry-ui/fixtures'
import * as au from '../audience-builder-ui/fixtures'
import { cascaded, inherited, value } from './css'

afterEach(() => { cleanup(); fields.reset() })

const WIDTHS = [375, 768, 1440]
const never = () => new Promise<Response>(() => {})

describe('F-24：客戶欄位「用在」讀取中', () => {
  async function loading(code: string) {
    const api = fields.mockApi()
    api.override = (c) => (c.path === '/api/v1/suppression-rules' ? never() : null)
    await fields.openFields(fields.user())
    const cell = (await fields.row(code)).querySelector<HTMLElement>('td[data-label="用在"]')!
    expect(cell.textContent, '前置條件：正在讀').not.toContain('退訂欄位')
    return cell
  }
  const visibleText = (cell: HTMLElement) => {
    const clone = cell.cloneNode(true) as HTMLElement
    clone.querySelectorAll('.sr').forEach((e) => e.remove())
    return (clone.textContent ?? '').trim()
  }
  const zero = (v: string | undefined) => v === undefined || /^0[a-z%]*$/.test(value(v)!)

  it('占位不可以比一行字高：沒有上下外距、內距', async () => {
    const cell = await loading('member_tier')
    for (const el of [...cell.querySelectorAll('*')].filter((e) => !e.closest('.sr'))) {
      for (const w of WIDTHS) {
        const s = cascaded(el, w)
        for (const p of ['margin-top', 'margin-bottom', 'padding-top', 'padding-bottom']) {
          expect(zero(s[p]), `${w} <${el.tagName.toLowerCase()} class="${el.className}"> ${p}: ${s[p]}`).toBe(true)
        }
        const h = value(s.height)
        if (h && h !== 'auto') {
          const em = /^([\d.]+)(em|rem|lh)$/.exec(h)
          const px = /^([\d.]+)px$/.exec(h)
          expect(em ? Number(em[1]) <= (em[2] === 'lh' ? 1 : 1.6) : !!px && Number(px[1]) <= 25, `${w} height: ${h}`).toBe(true)
        }
      }
    }
  })

  it('欄寬不因為讀完而變：欄寬是固定的，或讀取中已經把知道的用處寫出來', async () => {
    const cell = await loading('member_tier')
    const table = cell.closest('table')!
    const th = table.querySelectorAll('thead th')[3]
    for (const w of [768, 1440]) {
      const fixed =
        cascaded(table, w)['table-layout'] === 'fixed' || [th, cell].some((e) => /\d/.test(cascaded(e, w).width ?? '')) || !!table.querySelector('col')
      const known = /4 個受眾/.test(visibleText(cell)) && /2 個旅程/.test(visibleText(cell))
      expect(fixed || known, `${w}：欄寬現在跟著占位走`).toBe(true)
    }
  })
})

describe('F-31：受眾列表人數', () => {
  /** 一行字的基線離行頂多遠（px） */
  const baseline = (el: Element, w: number) => {
    const px = (v: string | undefined) => {
      const m = /^([\d.]+)(px|rem|em)?$/.exec(value(v) ?? '')
      return m ? Number(m[1]) * (m[2] === 'px' ? 1 : 16) : 16
    }
    const size = px(inherited(el, 'font-size', w))
    const lh = value(inherited(el, 'line-height', w)) ?? '1.6'
    const line = lh.endsWith('px') ? parseFloat(lh) : (parseFloat(lh) || 1.2) * size
    return (line - size) / 2 + 0.88 * size
  }
  /** 這一格第一行的基線：區塊自己的字行，加上同一行裡的行內元素 */
  const firstLine = (cell: HTMLElement, w: number) => {
    const isBlock = (e: Element) => /^(block|flex|grid)$/.test(cascaded(e, w).display ?? '')
    const kids = [...cell.children]
    if (kids[0] && isBlock(kids[0])) return baseline(kids[0], w)
    const line: Element[] = /flex|grid/.test(cascaded(cell, w).display ?? '') ? [] : [cell]
    for (const k of kids) {
      if (isBlock(k)) break
      line.push(k)
    }
    return Math.max(...line.map((e) => baseline(e, w)))
  }

  it('等候中、計算中、算好：靠基線對齊的話，第一行的基線要一樣', async () => {
    au.reset()
    const api = au.mockApi()
    const waiting: ((r: Response) => void)[] = []
    api.override = (c) => {
      if (c.method !== 'GET' || !/\/audiences\/[^/]+\/estimate$/.test(c.path)) return null
      const d = au.deferred()
      waiting.push(d.resolve)
      return d.promise
    }
    au.start()
    await waitFor(() => expect(waiting.length).toBeGreaterThanOrEqual(2))
    const cells = () => [...document.querySelectorAll<HTMLElement>('table.au-list .au-cell')]
    const measure = (cell: HTMLElement) => [768, 1440].map((w) => ({ align: cascaded(cell.closest('td')!, w)['vertical-align'], at: firstLine(cell, w) }))
    const of = async (text: string) => {
      const cell = await waitFor(() => {
        const hit = cells().find((c) => c.textContent!.includes(text))
        expect(hit, text).toBeTruthy()
        return hit!
      })
      return measure(cell)
    }
    const queued = await of('等候中')
    const busy = await of('計算中')
    waiting.shift()!(au.json(au.estimate(1248)))
    await waitFor(() => expect(au.squash(document.body.textContent)).toContain('1,248人'))
    const done = await of('1,248')
    for (const [i, w] of [768, 1440].entries()) {
      if (done[i].align !== 'baseline') continue
      expect(Math.abs(done[i].at - busy[i].at), `${w}：計算中 ${busy[i].at}px → 算好 ${done[i].at}px`).toBeLessThan(0.5)
      expect(Math.abs(done[i].at - queued[i].at), `${w}：等候中 ${queued[i].at}px → 算好 ${done[i].at}px`).toBeLessThan(0.5)
    }
  })
})
