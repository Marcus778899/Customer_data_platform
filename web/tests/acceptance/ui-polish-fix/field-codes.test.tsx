// @vitest-environment jsdom
/**
 * ui-polish-fix 驗收條件 3（#356）：欄位代碼只在「.」「_」後斷行。
 * 依 docs/ui/audience.md「自行決定」與設計稿 fx-ident：代碼在每個「.」「_」後放 <wbr>（文字內容不變），
 * 樣式不可在字中間斷（樣式見 css-rules.test.ts）。
 */
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PID, backend, json, page, profileDetail, resetEnv, start, teardown } from '../journey-customer-ui/fixtures'
import { advanced, heading, openTrace, waiting, freezeNow, unfreeze, NOW_EARLY } from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => {
  cleanup()
  teardown()
  unfreeze()
})

/** 元素內容，<wbr> 換成「|」 */
function breaks(node: Node): string {
  if (node.nodeName === 'WBR') return '|'
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  return [...node.childNodes].map(breaks).join('')
}
const expected = (code: string) => code.replace(/([._])/g, '$1|')

/** 文字剛好是這個代碼的最內層元素 */
function codeEl(root: ParentNode, code: string): HTMLElement {
  const hits = [...root.querySelectorAll<HTMLElement>('*')].filter(
    (e) => e.textContent === code && ![...e.children].some((c) => c.textContent === code),
  )
  expect(hits.length, `找不到文字為「${code}」的元素`).toBeGreaterThan(0)
  return hits[0]
}

const LONG = 'shipping_address_recipient_phone'

describe('#356 欄位代碼的斷行點', () => {
  it('客戶頁的屬性名稱：只在「_」「.」後可斷，文字不變', async () => {
    backend({
      [`GET /api/v1/profiles/${PID}`]: () =>
        json(profileDetail({ attributes: { [LONG]: '***', 'crm.member_level': 'gold', tier: 'vip' }, masked_paths: [`attributes.${LONG}`] })),
      [`GET /api/v1/profiles/${PID}/enrollments`]: () => json(page([])),
    })
    start(`/customers/${PID}`)
    await screen.findByText(LONG, { selector: 'dt' })
    const root = document.querySelector('main')!
    for (const code of [LONG, 'crm.member_level', 'tier']) {
      const el = codeEl(root, code)
      expect(breaks(el)).toBe(expected(code))
      expect(el.classList.contains('path'), `代碼「${code}」要套 .path`).toBe(true)
    }
  })

  it('客戶頁的識別碼表：類型欄套 .idt（不從字中間斷）', async () => {
    backend({
      [`GET /api/v1/profiles/${PID}`]: () => json(profileDetail()),
      [`GET /api/v1/profiles/${PID}/enrollments`]: () => json(page([])),
    })
    start(`/customers/${PID}`)
    const table = await screen.findByRole('table', { name: '識別碼' })
    expect(table.classList.contains('idt')).toBe(true)
    expect(within(table).getByRole('cell', { name: '會員編號' })).toBeTruthy()
  })

  it('旅程進度頁進階資訊：事件屬性名稱與已遮罩欄位路徑', async () => {
    freezeNow(NOW_EARLY)
    const base = waiting()
    const path = `trigger_snapshot.properties.${LONG}`
    openTrace(
      {},
      waiting({
        trigger_snapshot: { ...base.trigger_snapshot, properties: { [LONG]: '***' } },
        masked_paths: [path],
      }),
    )
    await heading()
    const box = advanced()
    expect(breaks(codeEl(box, LONG))).toBe(expected(LONG))
    expect(breaks(codeEl(box, path))).toBe(expected(path))
  })
})
