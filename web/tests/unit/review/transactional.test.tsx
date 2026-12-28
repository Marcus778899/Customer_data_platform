// @vitest-environment jsdom
/** 交易通知清單：存檔失敗、送審後又發版、排序、放不下時可用鍵盤捲 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, cleanup, deferred, editorBackend, draftBody, json, openEditor, problem, resetEnv, screen, selectNode, teardown,
  typeInto, userEvent, waitFor, within,
} from '../../acceptance/journey-canvas-ui/fixtures'
import { render } from '@testing-library/react'
import { COUNTS_PATH, audienceRoutes, audNode, countItem, journey, NAME, SEG } from '../../acceptance/canvas-audience-ui/fixtures'
import { THREE, VALIDATE, dlg, dtext, item, openSubmit, report, txn } from '../../acceptance/canvas-message-type-ui/fixtures'
import { TransactionalList } from '../../../src/pages/review/Transactional'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const list = (nodes: ReturnType<typeof txn>[], props: { publishedVersion?: number; baseVersion?: number } = {}) =>
  render(<TransactionalList nodes={nodes} mode="review" publishedVersion={props.publishedVersion ?? 3} baseVersion={props.baseVersion ?? 3} onRetry={() => {}} />)

describe('送審對話框：第一次存檔失敗', () => {
  const NOT_SAVED = '剛才草稿沒有存成功，還沒檢查交易通知節點'
  const counts = () => json({ items: [countItem('aud_1', SEG.value, NAME.value, 77)], cancelled_holds: [], as_of: '2026-12-26T02:00:00Z' })
  const failOnce = () => {
    let n = 0
    return () => (n++ === 0 ? problem(500, 'INTERNAL_ERROR') : json(draftBody({ revision: 5 })))
  }

  it('按人數那塊的「再算一次」存成功：清單區仍說沒檢查，可再試一次', async () => {
    editorBackend({
      def: journey(audNode()),
      routes: { ...audienceRoutes(), [`PUT ${DRAFT_PATH}`]: failOnce(), [`GET ${COUNTS_PATH}`]: counts, [VALIDATE]: () => report(THREE()) },
    })
    await openEditor()
    await selectNode('提醒信')
    await typeInto('範本代碼', 'tpl_x')
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain(NOT_SAVED))
    expect(dtext()).toContain('存好之後才會列出來。')
    expect(dtext()).not.toMatch(/列不出|讀不到|還是可以送審/)
    await userEvent.click(await within(dlg()).findByRole('button', { name: '再算一次' }))
    await waitFor(() => expect(dtext()).toContain('77 人'))
    expect(dtext()).toContain(NOT_SAVED)
    await userEvent.click(within(dlg()).getByRole('button', { name: '再試一次' }))
    await waitFor(() => expect(item('付款完成通知', dlg())).toBeTruthy())
    expect(dtext()).not.toContain(NOT_SAVED)
  })

  it('之後讀到暫停、自動又存一次成功：清單區不留空白', async () => {
    let gate: ReturnType<typeof deferred<Response>> | null = null
    const ed = editorBackend({ routes: { [`PUT ${DRAFT_PATH}`]: failOnce(), [`GET ${COUNTS_PATH}`]: counts, [VALIDATE]: () => report(THREE()) } })
    const prev = globalThis.fetch
    const detailPath = DRAFT_PATH.replace(/\/draft$/, '')
    globalThis.fetch = async (input, init) => {
      const res = await prev(input, init)
      if (!gate || new URL(String(input), 'http://x').pathname !== detailPath) return res
      const body = await res.json()
      await gate.promise
      return json({ ...body, has_entry_hold: true })
    }
    await openEditor()
    await selectNode('VIP 專屬關心')
    await typeInto('範本代碼', 'tpl_x')
    gate = deferred<Response>()
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain(NOT_SAVED))
    expect(ed.puts().length).toBe(1)
    gate.resolve(json({}))
    await waitFor(() => expect(ed.puts().length).toBe(2))
    expect(dtext()).toContain(NOT_SAVED)
  })

  it.each([
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
  ])('validate 回 %s：不寫還是可以送審', async (status, code) => {
    editorBackend({ routes: { [VALIDATE]: () => problem(status, code) } })
    await openEditor()
    await openSubmit()
    await waitFor(() => expect(dtext()).toContain('現在可能也不能送審，請重新整理頁面確認。'))
    expect(dtext()).not.toContain('還是可以送審')
  })
})

describe('清單', () => {
  it('送審後又發了別的版本：不說跟目前上線的相同', () => {
    list([txn('a', '驗證碼', 'UNCHANGED')], { baseVersion: 3, publishedVersion: 4 })
    expect(screen.getByText('跟送審時的 v3 相同；現在上線的是 v4，沒有跟它比過。')).toBeTruthy()
  })

  it('比對版本就是上線版：照原句', () => {
    list([txn('a', '驗證碼', 'UNCHANGED')])
    expect(screen.getByText('跟目前上線的 v3 相同。')).toBeTruthy()
  })

  it('沒有改的排最後，其他維持原本順序', () => {
    list([txn('a', '甲', 'UNCHANGED'), txn('b', '乙', 'CHANGED'), txn('c', '丙', 'UNCHANGED'), txn('d', '丁', 'NEW')])
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('b')!.textContent)).toEqual(['乙', '丁', '甲', '丙'])
  })

  it('放不下：清單可用 Tab 走到，框底寫總數', async () => {
    const proto = HTMLUListElement.prototype
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get: () => 500 })
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => 320 })
    try {
      list(THREE())
      await userEvent.tab()
      expect(document.activeElement).toBe(screen.getByRole('list', { name: '交易通知節點清單' }))
      expect(screen.getByText('共 3 個，往下捲看其他')).toBeTruthy()
    } finally {
      delete (proto as { scrollHeight?: number }).scrollHeight
      delete (proto as { clientHeight?: number }).clientHeight
    }
  })
})
