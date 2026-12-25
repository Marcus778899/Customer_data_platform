// @vitest-environment jsdom
/**
 * ui-polish-fix 驗收條件 1：審核頁「退回」「核准並發佈」同高同排，不能核准的原因在標頭下整行。
 * 依 docs/ui/audience.md「本輪修正」與元件表（標頭 `.jh`、按鈕列 `.jh-acts`、原因 `.jh-why`）、設計稿 fx-review。
 * jsdom 不排版：「同排」以兩顆鈕是同一個按鈕列的直接子元素驗證（原因不可夾在某顆鈕下面撐高它）；
 * 各斷點的樣式另見 css-rules.test.ts。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AMY, REVIEW_PATH, WANG, REF_AMY, REF_WANG, cleanup, journeyBackend, resetEnv, screen, start, teardown, user,
} from '../journey-review-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => {
  cleanup()
  teardown()
})

async function openReview(me: ReturnType<typeof user>, submitter = REF_AMY) {
  journeyBackend({ me, kind: 'pending', submitter })
  start(REVIEW_PATH)
  const h1 = await screen.findByRole('heading', { level: 1, name: /審核 v4/ })
  return {
    h1,
    reject: screen.getByRole('button', { name: '退回' }),
    approve: screen.getByRole('button', { name: '核准並發佈' }),
  }
}

const describedBy = (el: Element) => {
  const id = el.getAttribute('aria-describedby')
  return id ? document.getElementById(id.split(/\s+/)[0]) : null
}

/** 兩顆鈕同一個按鈕列；回傳那一列 */
function sameRow(reject: Element, approve: Element): Element {
  const row = reject.parentElement!
  expect(approve.parentElement, '兩顆鈕要是同一列的直接子元素').toBe(row)
  expect(row.classList.contains('jh-acts'), `按鈕列應為 .jh-acts，實際 class="${row.className}"`).toBe(true)
  return row
}

/** 原因在標頭裡、按鈕列之外且排在後面（整行） */
function reasonBelow(button: Element, row: Element, h1: Element): HTMLElement {
  const reason = describedBy(button)
  expect(reason, `「${button.textContent}」要以 aria-describedby 連到原因`).toBeTruthy()
  expect(reason!.classList.contains('jh-why'), `原因應為 .jh-why，實際 class="${reason!.className}"`).toBe(true)
  expect(row.contains(reason), '原因不可放在按鈕列裡').toBe(false)
  expect(row.compareDocumentPosition(reason!) & Node.DOCUMENT_POSITION_FOLLOWING, '原因要排在按鈕列下方').toBeTruthy()
  const header = reason!.closest('.jh')
  expect(header, '原因要在標頭（.jh）裡').toBeTruthy()
  expect(header!.contains(h1) && header!.contains(row), '標題、按鈕、原因在同一個標頭').toBe(true)
  return reason!
}

describe('審核頁標頭', () => {
  it('編輯者：兩顆鈕同排且停用，原因是標頭下的一行，兩顆都指向它', async () => {
    const { h1, reject, approve } = await openReview(AMY)
    const row = sameRow(reject, approve)
    expect(reject.getAttribute('aria-disabled')).toBe('true')
    expect(approve.getAttribute('aria-disabled')).toBe('true')
    const a = reasonBelow(approve, row, h1)
    const b = reasonBelow(reject, row, h1)
    expect(b).toBe(a)
    expect(a.textContent).toMatch(/只有管理員可以/)
    expect(document.querySelectorAll('.jh-why')).toHaveLength(1)
  })

  it('管理員看自己送的：只有核准停用，原因在下方整行；退回可用且不掛原因', async () => {
    const { h1, reject, approve } = await openReview(WANG, REF_WANG)
    const row = sameRow(reject, approve)
    expect(approve.getAttribute('aria-disabled')).toBe('true')
    expect(reject.getAttribute('aria-disabled')).toBeNull()
    expect(describedBy(reject)).toBeNull()
    expect(reasonBelow(approve, row, h1).textContent).toContain('不能核准自己送審的版本，請另一位管理員審核。')
  })

  it('管理員看別人送的：兩顆鈕同排可用，沒有原因列', async () => {
    const { reject, approve } = await openReview(WANG)
    sameRow(reject, approve)
    expect(approve.getAttribute('aria-disabled')).toBeNull()
    expect(reject.getAttribute('aria-disabled')).toBeNull()
    expect(document.querySelector('.jh-why')).toBeNull()
  })
})
