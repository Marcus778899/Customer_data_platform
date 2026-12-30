// @vitest-environment jsdom
/**
 * F-2 的另一半：要重打人數或名稱、要填原因的對話框，按 Enter 不會送出（docs/ui/uat-fix-v0.5.0.md 1.5）。
 * 這幾條現在就會過；防的是 Dialog.tsx 加了 onEnter 之後改到別人。
 */
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import * as holds from '../entry-hold-ui/fixtures'
import * as review from '../journey-review-ui/fixtures'
import * as sup from '../suppression-list-ui/fixtures'

afterEach(() => {
  cleanup()
  holds.teardown()
  holds.resetEnv()
  sup.resetAll()
})

const settle = () => new Promise((r) => setTimeout(r, 150))
const enter = (el: Element) => fireEvent.keyDown(el, { key: 'Enter', code: 'Enter', keyCode: 13 })

describe('要重打人數或名稱：Enter 什麼都不做', () => {
  it('放行', async () => {
    const { api } = holds.openHolds()
    await holds.openRelease()
    await userEvent.type(holds.countBox(), '12480{Enter}')
    enter(holds.countBox())
    await settle()
    expect(holds.posts(api)).toEqual([])
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('整批解除', async () => {
    const w = sup.open({ path: '/suppressions?tab=imports' })
    await sup.press(`整批解除「${sup.FILE}」`)
    const d = await sup.findDialog()
    const reason = within(d).getByRole('textbox', { name: /原因/ })
    await userEvent.type(reason, '匯錯名單')
    const inputs = [...d.querySelectorAll<HTMLInputElement>('input')]
    expect(inputs.length).toBeGreaterThan(0)
    for (const input of inputs) {
      await userEvent.type(input, '3097{Enter}')
      enter(input)
    }
    await settle()
    expect(w.calls('POST', /lift$/)).toEqual([])
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('停止旅程', async () => {
    const { api } = await review.openJourney({ me: review.AMY, kind: 'active' })
    await userEvent.click(await review.mustAction('停止旅程'))
    const d = await review.dialog('停止「棄單挽回」？')
    await userEvent.type(within(d).getByLabelText(/停止原因/), '活動結束')
    const name = within(d).getByLabelText(/輸入旅程名稱/)
    await userEvent.type(name, '棄單挽回{Enter}')
    enter(name)
    await settle()
    expect(api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/stop'))).toEqual([])
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('要填原因：Enter 是換行', () => {
  it('解除', async () => {
    const w = sup.open({ items: [sup.sup()] })
    await userEvent.click(await screen.findByRole('button', { name: /解除.*林志明|林志明.*解除/ }))
    const d = await sup.findDialog()
    const reason = await within(d).findByRole<HTMLTextAreaElement>('textbox', { name: /原因/ })
    await userEvent.type(reason, '第一行{Enter}第二行')
    await settle()
    expect(reason.value).toBe('第一行\n第二行')
    expect(w.calls('POST', /lift$/)).toEqual([])
  })
})
