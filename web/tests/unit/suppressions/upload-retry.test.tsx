// @vitest-environment jsdom
/** 查完沒有加入、改了說明，而第一次其實晚一步寫入：再送之前查得到，不送第二次，也不說現在的內容送出了 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EDITOR, IMP3, IMPORTS, imp, importResult, open, press, problem, resetAll, screen, sees, userEvent, waitFor,
} from '../../acceptance/suppression-list-ui/fixtures'

beforeEach(resetAll)
afterEach(resetAll)

describe('再送一次', () => {
  it('改了說明、第一次晚一步寫入：顯示第一次那批並寫明現在的內容沒有送', async () => {
    const w = open({ role: 'EDITOR', path: '/suppressions/import' })
    await screen.findByRole('heading', { level: 1, name: '上傳名單' })
    const input = await waitFor(() => document.querySelector<HTMLInputElement>('input[type="file"]')!)
    await userEvent.upload(input, new File(['Email\na@example.com\n'], '名單.csv', { type: 'text/csv' }))
    await userEvent.click(await screen.findByRole('radio', { name: /Email/ }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'email')
    w.on('POST', IMPORTS, () => problem(504, 'GATEWAY_TIMEOUT'))
    await press(/^加入 1 個 email$/)
    await press('查結果')
    await sees('剛才沒有加入')

    w.off()
    const r = importResult('EMAIL', ['a@example.com'])
    w.imports = [
      imp({
        import_id: IMP3, type: 'EMAIL', file_name: '名單.csv', note: null, total: r.total, added: r.added, duplicated: r.duplicated,
        invalid: r.invalid, active_count: r.added, created_by: { user_id: EDITOR.user_id, display_name: EDITOR.display_name },
      }),
      ...w.imports,
    ]
    await userEvent.type(screen.getByRole('textbox', { name: /^說明/ }), '新的說明')
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 1 個 email/ })
    await sees('現在選的內容沒有送出')
    expect(w.calls('POST', IMPORTS)).toHaveLength(1)
  })
})
