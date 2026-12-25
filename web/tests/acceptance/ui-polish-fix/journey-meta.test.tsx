// @vitest-environment jsdom
/**
 * ui-polish-fix 驗收條件 2（#351）：旅程頁標頭沒有以「・」開頭的行。
 * 依 docs/ui/audience.md「自行決定」（「・」跟著前一項斷行）與 audience.css 7-2（`.meta2`）：
 * 標頭的各項資訊是清單項目，分隔點由樣式接在前一項後面（樣式見 css-rules.test.ts）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { within } from '@testing-library/react'
import { cleanup, openJourney, resetEnv, screen, teardown, waitFor, type Kind } from '../journey-review-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => {
  cleanup()
  teardown()
})

async function metaItems(kind: Kind) {
  await openJourney({ kind })
  const header = screen.getByRole('heading', { level: 1 }).closest('header')!
  return waitFor(() => {
    const items = within(header).getAllByRole('listitem')
    return items.map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim())
  })
}

describe('#351 旅程頁標頭的資訊列', () => {
  it('每項資訊各自是一個清單項目，沒有任何一項以「・」開頭', async () => {
    const items = await metaItems('active')
    for (const re of [/^最新版本 v3/, /^最近發佈/, /^最後更新/]) expect(items.some((t) => re.test(t)), `缺 ${re}：${items.join('｜')}`).toBe(true)
    for (const t of items) expect(t.startsWith('・'), `項目「${t}」以「・」開頭`).toBe(false)
  })

  it('送審中多出的草稿與送審資訊也一樣', async () => {
    const items = await metaItems('pending')
    expect(items.some((t) => t.includes('送審')), items.join('｜')).toBe(true)
    expect(items.some((t) => t.includes('草稿 v4'))).toBe(true)
    for (const t of items) expect(t.startsWith('・'), `項目「${t}」以「・」開頭`).toBe(false)
  })
})
