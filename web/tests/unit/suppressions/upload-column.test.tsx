// @vitest-environment jsdom
/** 選的欄與種類跟著「這一次讀出來的內容」走：換編碼再換回來，先前手選的不可以復活；被拒絕的訊息也不跟到新內容 */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { IMPORTS, main, open, press, problem, resetAll, screen, userEvent, waitFor } from '../../acceptance/suppression-list-ui/fixtures'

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

it('被拒絕後只換編碼、不做別的操作：「沒有送出」消失', async () => {
  const w = open({ role: 'EDITOR', path: '/suppressions/import' })
  w.on('POST', IMPORTS, () => problem(400, 'VALIDATION_FAILED'))
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"]')
    expect(el).not.toBeNull()
    return el!
  })
  // 欄名是 ASCII，兩種編碼都猜得出手機，換完不用手選；最後一列的 Big5 位元組讓畫面提供改用別的編碼
  const bytes = new Uint8Array([...new TextEncoder().encode('phone\n0944000001\n0944000002\n'), 0xa4, 0xe2, 0x0a])
  await userEvent.upload(input, new File([bytes], 'a.csv', { type: 'text/csv' }))
  await waitFor(() => expect(type()).toBe('PHONE'))
  await press(/^加入 \d/)
  await waitFor(() => expect(main()).toContain('沒有送出'))
  await press('改用 UTF-8 讀')
  await screen.findByRole('button', { name: '改用 Big5 讀' })
  expect(type()).toBe('PHONE')
  expect(main()).not.toContain('沒有送出')
})
