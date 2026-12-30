// @vitest-environment jsdom
/** 選的欄與種類跟著「這一次讀出來的內容」走：換編碼再換回來，先前手選的不可以復活 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { open, press, resetAll, screen, userEvent, waitFor } from '../../acceptance/suppression-list-ui/fixtures'

beforeEach(resetAll)
afterEach(resetAll)

/** Big5：「手機」＋兩支號碼 */
const BIG5 = new Uint8Array([0xa4, 0xe2, 0xbe, 0xf7, ...new TextEncoder().encode('\n0944000001\n0944000002\n')])
const type = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '這一欄是什麼' }).value

it('在 Big5 手選裝置 ID → 換 UTF-8 → 換回 Big5：重新猜成手機', async () => {
  open({ role: 'EDITOR', path: '/suppressions/import' })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"]')
    expect(el).not.toBeNull()
    return el!
  })
  await userEvent.upload(input, new File([BIG5], 'a.csv', { type: 'text/csv' }))
  await waitFor(() => expect(type()).toBe('PHONE'))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'DEVICE_ID')
  await press('改用 UTF-8 讀')
  await waitFor(() => expect(type()).toBe(''))
  await press('改用 Big5 讀')
  await waitFor(() => expect(type()).toBe('PHONE'))
})
