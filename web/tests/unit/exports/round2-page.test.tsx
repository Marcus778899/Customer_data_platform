// @vitest-environment jsdom
/** 第 2 輪第 1、3、6 項在整頁上的其他順序。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  EXPORTS, PREVIEW, box, clickDialog, clickEl, debounce, dialog, fail, mainEl, norm, once, pageControl, pageText, problem,
  ready, resetAll, settle, startSend, until,
} from '../../acceptance/export-create-ui/fixtures'

afterEach(resetAll)

const realImmediate = globalThis.setImmediate
const env = globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }

async function unsure() {
  const w = await ready()
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  return w
}

describe('第 1 項：查結果剛回來、畫面還沒更新完時按 Esc', () => {
  it('頁面停在「還沒看到」，不退回「不確定」', async () => {
    const w = await unsure()
    let answer!: (r: Response) => void
    once(w, 'GET', EXPORTS, () => new Promise<Response>((r) => (answer = r)))
    await clickDialog('查結果')
    await until('查詢送出', () => answer)
    // 一定要在 act 外面送 Esc
    const before = env.IS_REACT_ACT_ENVIRONMENT
    env.IS_REACT_ACT_ENVIRONMENT = false
    let pressed = false
    const seen = new MutationObserver(() => {
      if (!/查過了/.test(dialog()?.textContent ?? '')) return
      seen.disconnect()
      pressed = true
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    seen.observe(document.body, { childList: true, subtree: true, characterData: true })
    try {
      answer(new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200 }))
      for (let i = 0; i < 50; i++) await new Promise((r) => realImmediate(r))
    } finally {
      seen.disconnect()
      env.IS_REACT_ACT_ENVIRONMENT = before
    }
    await settle()
    expect(pressed).toBe(true)
    expect(dialog()).toBeNull()
    expect(pageText()).toContain('查過了，還沒看到這次的名單。')
    expect(pageControl('再送一次')).toBeTruthy()
  })
})

describe('第 3 項：先成功、改勾選後斷線', () => {
  it('聯絡方式不寫上一次的人數', async () => {
    const w = await ready()
    w.on('POST', PREVIEW, fail.offline)
    await clickEl(box('手機'))
    await debounce()
    expect(norm(box('Email').labels![0])).toBe('Email個資沒有算出來')
  })
})

describe('第 6 項：上方換成版本說明後', () => {
  it('被擋的那一句一直在右欄，上方換版也不會不見', async () => {
    const w = await unsure()
    await clickDialog('查結果')
    await settle()
    once(w, 'POST', EXPORTS, () => problem(422, 'SOMETHING'))
    await clickDialog('再送一次')
    await settle()
    const right = () => norm(mainEl().querySelector('.ex-unconfirmed'))
    expect(right()).toContain('這次沒有開始製作')
    w.bump()
    await clickEl(box('手機'))
    await debounce()
    await debounce()
    expect(norm(mainEl().querySelector('.ex-notice'))).toContain('現在是第 4 版')
    expect(right()).toContain('這次沒有開始製作')
  })
})
