// @vitest-environment jsdom
/**
 * backlog-ui-fix：F-34 驗證出「群組至少要有一個條件」，補好之後面板與狀態列不可繼續顯示已過時的錯誤數（要再按驗證才更新）。
 * 期望（派工單背景）：修好後不再顯示已過時的錯誤數。做法不限：改動後清掉舊結果，或自動重新驗證。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, bodyText, cleanup, editorBackend, json, nodeButton, openEditor, resetEnv, screen, selectNode, teardown, userEvent, waitFor,
} from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const VALIDATE = `POST ${DRAFT_PATH}/validate`
const EMPTY_GROUP = {
  valid: false,
  errors: [{ field: 'definition.nodes[3].config.condition', message: '「是 VIP？」的條件群組至少要有一個條件。', rule: null, node_id: 'cond_vip' }],
  warnings: [],
}
const OK = { valid: true, errors: [], warnings: [] }

describe('F-34 補好條件後，舊的錯誤數不再顯示', () => {
  it('驗證出 1 個錯誤（狀態列「有 1 個錯誤」）→ 補上條件 → 狀態列與驗證結果面板不再顯示「1 個錯誤」', async () => {
    let n = 0
    editorBackend({ routes: { [VALIDATE]: () => json(n++ === 0 ? EMPTY_GROUP : OK) } })
    await openEditor()
    await selectNode('是 VIP？')
    // 先把條件移光，讓群組是空的
    await userEvent.click(await screen.findByRole('button', { name: '移除這個條件' }))
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await waitFor(() => expect(bodyText()).toContain('有 1 個錯誤'))
    expect(bodyText()).toContain('1 個錯誤要修正才能送審')
    // 補上條件（修好）
    await selectNode('是 VIP？')
    const add = await screen.findByRole('button', { name: /^加入(欄位)?條件$/ })
    await userEvent.click(add)
    await waitFor(() => expect(bodyText()).not.toMatch(/有 1 個錯誤/))
    expect(bodyText()).not.toMatch(/1 個錯誤要修正才能送審/)
  })

  it('舊結果清掉後，節點上的「有錯誤」紅框也不再掛著；再按「驗證」才會得到新的結果', async () => {
    let n = 0
    const ed = editorBackend({ routes: { [VALIDATE]: () => json(n++ === 0 ? EMPTY_GROUP : OK) } })
    await openEditor()
    await selectNode('是 VIP？')
    await userEvent.click(await screen.findByRole('button', { name: '移除這個條件' }))
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await waitFor(() => expect(nodeButton('是 VIP？').textContent).toContain('有錯誤'))
    await selectNode('是 VIP？')
    await userEvent.click(await screen.findByRole('button', { name: /^加入(欄位)?條件$/ }))
    await waitFor(() => expect(nodeButton('是 VIP？').textContent).not.toContain('有錯誤'))
    await userEvent.click(screen.getByRole('button', { name: '驗證' }))
    await waitFor(() => expect(ed.api.calls.filter((c) => c.path === `${DRAFT_PATH}/validate`).length).toBeGreaterThanOrEqual(2))
    expect(bodyText()).not.toMatch(/有 \d+ 個錯誤/)
  })
})
