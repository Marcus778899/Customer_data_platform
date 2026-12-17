// @vitest-environment jsdom
/** backlog-ui-fix：送審對話框三點文案（docs/ui/backlog-ui.md「送審對話框」）。 */
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editorBackend, openEditor, resetEnv, teardown } from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

async function openSubmit() {
  await openEditor()
  await userEvent.click(screen.getByRole('button', { name: '送審' }))
  return screen.findByRole('dialog', { name: '把「棄單挽回」送審？' })
}
const points = (d: HTMLElement) => [...d.querySelectorAll('li')].map((li) => (li.textContent ?? '').replace(/\s+/g, ' ').trim())

describe('送審對話框', () => {
  it('有上線版本（v3）：三點＝草稿 v4 內容送審／送審後鎖定、先撤回／管理員核准前線上仍是 v3', async () => {
    editorBackend()
    const d = await openSubmit()
    expect(points(d)).toEqual([
      '會以草稿 v4 的目前內容送審。',
      '送審後草稿會鎖定；要再修改，請先撤回送審。',
      '管理員核准前，線上仍是 v3，新客戶照 v3 走。',
    ])
    expect(d.textContent).not.toMatch(/送審後草稿鎖定|上線的仍是|還沒有上線的版本/)
    expect(within(d).getByRole('button', { name: '送審' })).toBeTruthy()
  })

  it('沒有上線版本：第二點同上，第三點「這個旅程還沒上線過，管理員核准後才會開始讓客戶進入。」，草稿 v1', async () => {
    editorBackend({ detail: { status: 'DRAFT', latest_version: null, published_at: null, versions: [] } })
    const d = await openSubmit()
    expect(points(d)).toEqual([
      '會以草稿 v1 的目前內容送審。',
      '送審後草稿會鎖定；要再修改，請先撤回送審。',
      '這個旅程還沒上線過，管理員核准後才會開始讓客戶進入。',
    ])
    expect(d.textContent).not.toMatch(/線上仍是|還沒有上線的版本/)
  })
})
