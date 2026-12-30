// @vitest-environment jsdom
/**
 * B-3 單欄名單自動選好、F-21 長欄名可換行。docs/ui/uat-fix-v0.5.0.md 2.2。
 * 欄位與種類都跟著檔案走：換了檔案或編碼，種類一定重新猜；沿用上一個檔的種類會讓人收得到不該收的行銷訊息。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  IMPORTS, button, json, main, open, press, problem, resetAll, userEvent, type Call, type World,
} from '../suppression-list-ui/fixtures'

beforeEach(resetAll)
afterEach(() => {
  cleanup()
  resetAll()
})

const PREVIEW = `${IMPORTS}/preview`
type Type = '' | 'EMAIL' | 'PHONE' | 'DEVICE_ID'
interface Csv {
  content: string | Uint8Array<ArrayBuffer>
  /** 這份檔案的值裡一定有的一個，用來認出試算是哪一份 */
  mark: string
  columns: number
  guess: Type
}
const csv = (content: string, mark: string, columns: number, guess: Type): Csv => ({ content, mark, columns, guess })

const ONE_EMAIL = csv('Email\nea@example.com\neb@example.com\n', 'ea@example.com', 1, 'EMAIL')
const ONE_PHONE = csv('手機\n0911000001\n0911000002\n', '0911000001', 1, 'PHONE')
const ONE_UNKNOWN = csv('ID\nAAAA-BBBB\nCCCC-DDDD\n', 'AAAA-BBBB', 1, '')
const ONE_BARE = csv('0922000001\n0922000002\n', '0922000001', 1, '')
const ONE_BARE_EMAIL = csv('amy@email.com\nbob@email.com\n', 'amy@email.com', 1, '')
const ONE_SINGLE = csv('VIP-A1\n', 'VIP-A1', 1, '')
const TWO_EMAIL = csv('email,姓名\nma@example.com,王\nmb@example.com,李\n', 'ma@example.com', 2, '')
const TWO_UNKNOWN = csv('ID,姓名\nMM-AA,王\nMM-BB,李\n', 'MM-AA', 2, '')
const TWO_BARE = csv('0933000001,台北\n0933000002,台中\n', '0933000001', 2, '')

/** Big5：「手機」＋兩支號碼（不是合法 UTF-8，畫面才會提供改用別的編碼） */
const big5 = (tail: string) => new Uint8Array([0xa4, 0xe2, 0xbe, 0xf7, ...new TextEncoder().encode(tail)])
const BIG5_ONE = big5('\n0944000001\n0944000002\n')
const BIG5_TWO = big5(',x\n0955000001,a\n0955000002,b\n')

const LABEL: Record<Type, string> = { '': '請選擇', EMAIL: 'email', PHONE: '手機', DEVICE_ID: '裝置 ID' }

async function openUpload(before?: (w: World) => void) {
  const w = open({ role: 'EDITOR', path: '/suppressions/import', before })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  return w
}
let files = 0
async function choose(f: Csv | { content: Csv['content'] }) {
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"]')
    expect(el).not.toBeNull()
    return el!
  })
  const name = `名單-${++files}.csv`
  await userEvent.setup({ applyAccept: false }).upload(input, new File([f.content], name, { type: 'text/csv' }))
  await waitFor(() => expect(main()).toContain(name))
}
const radios = () => within(screen.getByRole('group', { name: '哪一欄是要封鎖的人？' })).queryAllByRole<HTMLInputElement>('radio')
const checked = () => radios().map((r) => r.checked)
const typeBox = () => screen.getByRole<HTMLSelectElement>('combobox', { name: '這一欄是什麼' })
const typeText = () => typeBox().selectedOptions[0].textContent
const headerBox = () => screen.getByRole<HTMLInputElement>('checkbox', { name: /第一列是欄名/ })
const previews = (w: World) => w.calls('POST', PREVIEW).map((c: Call) => c.body as { type: string; values: string[] })
const previewOf = (w: World, mark: string) => previews(w).filter((p) => p.values.includes(mark))
const settle = () => new Promise((r) => setTimeout(r, 150))

/** 畫面上的欄位與種類是這份檔案自己的；試算也只用這個種類 */
async function expectState(w: World, f: Csv, type: Type = f.guess) {
  await waitFor(() => expect(typeText()).toBe(LABEL[type]))
  expect(checked()).toEqual(f.columns === 1 ? [true] : Array.from({ length: f.columns }, () => false))
  if (type && f.columns === 1) {
    await waitFor(() => expect(previewOf(w, f.mark).length).toBeGreaterThan(0))
    await settle()
    expect([...new Set(previewOf(w, f.mark).map((p) => p.type))]).toEqual([type])
  } else {
    await settle()
    expect(previewOf(w, f.mark)).toEqual([])
  }
}

const FILES: [string, Csv][] = [
  ['一欄、欄名猜得出 email', ONE_EMAIL],
  ['一欄、欄名猜得出手機', ONE_PHONE],
  ['一欄、欄名猜不出', ONE_UNKNOWN],
  ['一欄、沒有欄名', ONE_BARE],
  ['一欄、沒有欄名、資料裡有 email 字樣', ONE_BARE_EMAIL],
  ['一欄、只有一列資料', ONE_SINGLE],
  ['兩欄、有一欄叫 email', TWO_EMAIL],
  ['兩欄、欄名猜不出', TWO_UNKNOWN],
  ['兩欄、沒有欄名', TWO_BARE],
]

describe('第一次選檔', () => {
  it.each(FILES)('%s', async (_name, f) => {
    const w = await openUpload()
    await choose(f)
    await expectState(w, f)
  })

  it('自動選好的仍可改，改完照樣先看預覽再送', async () => {
    const w = await openUpload()
    await choose(ONE_PHONE)
    await expectState(w, ONE_PHONE)
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await waitFor(() => expect(previews(w).at(-1)!.type).toBe('DEVICE_ID'))
    await press(/^加入 2 /)
    await waitFor(() => expect(w.calls('POST', IMPORTS)).toHaveLength(1))
    expect(w.calls('POST', IMPORTS)[0].body).toMatchObject({ type: 'DEVICE_ID', values: ['0911000001', '0911000002'] })
  })

  it('不用自己選就能送出，值不含欄名', async () => {
    const w = await openUpload()
    await choose(ONE_EMAIL)
    await press(/^加入 2 /)
    await waitFor(() => expect(w.calls('POST', IMPORTS)).toHaveLength(1))
    expect(w.calls('POST', IMPORTS)[0].body).toMatchObject({ type: 'EMAIL', values: ['ea@example.com', 'eb@example.com'] })
  })
})

describe('換檔：欄位與種類都重新來', () => {
  it.each<[string, Csv, Type | null, Csv]>([
    ['手機 → 猜不出', ONE_PHONE, null, ONE_UNKNOWN],
    ['手機 → 沒有欄名', ONE_PHONE, null, ONE_BARE],
    ['手機 → email', ONE_PHONE, null, ONE_EMAIL],
    ['email → 手機', ONE_EMAIL, null, ONE_PHONE],
    ['猜不出、自己選裝置 ID → 手機', ONE_UNKNOWN, 'DEVICE_ID', ONE_PHONE],
    ['猜不出、自己選裝置 ID → 沒有欄名', ONE_UNKNOWN, 'DEVICE_ID', ONE_BARE],
    ['手機改選裝置 ID → 猜不出', ONE_PHONE, 'DEVICE_ID', ONE_UNKNOWN],
    ['一欄 → 兩欄', ONE_PHONE, null, TWO_UNKNOWN],
    ['兩欄 → 一欄', TWO_EMAIL, null, ONE_UNKNOWN],
  ])('%s', async (_name, first, manual, second) => {
    const w = await openUpload()
    await choose(first)
    if (first.columns > 1) await userEvent.click(radios()[0])
    else await waitFor(() => expect(checked()).toEqual([true]))
    if (manual) await userEvent.selectOptions(typeBox(), manual)
    await choose(second)
    await expectState(w, second)
  })

  it('兩欄自己選好欄和種類 → 另一份兩欄：都不算數', async () => {
    const w = await openUpload()
    await choose(TWO_EMAIL)
    await userEvent.click(radios()[0])
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await choose(TWO_BARE)
    await expectState(w, TWO_BARE)
  })
})

describe('換編碼：欄位與種類都重新來', () => {
  const reread = (to: 'UTF-8' | 'Big5') => press(`改用 ${to} 讀`)

  it('一欄：Big5 猜得出手機，換 UTF-8 變亂碼就空著，換回來再猜', async () => {
    const w = await openUpload()
    await choose({ content: BIG5_ONE })
    await waitFor(() => expect(typeText()).toBe('手機'))
    expect(checked()).toEqual([true])
    await reread('UTF-8')
    await waitFor(() => expect(typeText()).toBe('請選擇'))
    expect(checked()).toEqual([true])
    await reread('Big5')
    await waitFor(() => expect(typeText()).toBe('手機'))
    expect(checked()).toEqual([true])
    await settle()
    expect([...new Set(previews(w).map((p) => p.type))]).toEqual(['PHONE'])
  })

  it('一欄：自己改過的種類換編碼後不留', async () => {
    await openUpload()
    await choose({ content: BIG5_ONE })
    await waitFor(() => expect(typeText()).toBe('手機'))
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await reread('UTF-8')
    await waitFor(() => expect(typeText()).toBe('請選擇'))
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await reread('Big5')
    await waitFor(() => expect(typeText()).toBe('手機'))
  })

  it('兩欄：選好的欄和種類換編碼後都不算數', async () => {
    await openUpload()
    await choose({ content: BIG5_TWO })
    await userEvent.click(radios()[0])
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await reread('UTF-8')
    await waitFor(() => expect(typeText()).toBe('請選擇'))
    expect(checked()).toEqual([false, false])
  })
})

describe('勾掉「第一列是欄名」：欄位與種類都留著', () => {
  it.each<[string, Type | null, Type]>([
    ['自動猜的', null, 'PHONE'],
    ['自己改的', 'DEVICE_ID', 'DEVICE_ID'],
  ])('一欄（%s）', async (_name, manual, type) => {
    const w = await openUpload()
    await choose(ONE_PHONE)
    await waitFor(() => expect(typeText()).toBe('手機'))
    if (manual) await userEvent.selectOptions(typeBox(), manual)
    await userEvent.click(headerBox())
    expect(headerBox().checked).toBe(false)
    await waitFor(() => expect(previews(w).at(-1)).toEqual({ type, values: ['手機', '0911000001', '0911000002'] }))
    expect(typeText()).toBe(LABEL[type])
    expect(checked()).toEqual([true])
    await userEvent.click(headerBox())
    await waitFor(() => expect(previews(w).at(-1)).toEqual({ type, values: ['0911000001', '0911000002'] }))
    expect(typeText()).toBe(LABEL[type])
    expect(checked()).toEqual([true])
  })

  it('兩欄：選好的欄和種類留著', async () => {
    await openUpload()
    await choose(TWO_EMAIL)
    await userEvent.click(radios()[0])
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await userEvent.click(headerBox())
    expect(typeText()).toBe('裝置 ID')
    expect(checked()).toEqual([true, false])
  })

  it('原本認成沒有欄名的檔，勾起來才照第一列猜；再勾掉回到第一次的樣子', async () => {
    await openUpload()
    await choose({ content: '手機2026\n0966000001\n0966000002\n' })
    await waitFor(() => expect(checked()).toEqual([true]))
    expect(headerBox().checked).toBe(false)
    expect(typeText()).toBe('請選擇')
    await userEvent.click(headerBox())
    await waitFor(() => expect(typeText()).toBe('手機'))
    await userEvent.click(headerBox())
    await waitFor(() => expect(typeText()).toBe('請選擇'))
    expect(checked()).toEqual([true])
  })
})

describe('被拒絕之後', () => {
  const REFUSED = '沒有送出，請重新整理再試一次。'
  const refuse = (w: World) => w.on('POST', IMPORTS, () => problem(400, 'VALIDATION_FAILED'))
  async function rejected(content: { content: Csv['content'] }) {
    const w = await openUpload(refuse)
    await choose(content)
    // 一欄目前要自己選、之後會自動選好：兩種都走得過
    await userEvent.click(radios()[0])
    await userEvent.selectOptions(typeBox(), 'PHONE')
    await press(/^加入 2 /)
    await waitFor(() => expect(main()).toContain(REFUSED))
    return w
  }

  it('換檔：訊息清掉，種類重新猜', async () => {
    const w = await rejected(ONE_PHONE)
    await choose(ONE_UNKNOWN)
    await expectState(w, ONE_UNKNOWN)
    await userEvent.selectOptions(typeBox(), 'DEVICE_ID')
    await screen.findByRole('button', { name: /^加入 2 / })
    expect(main()).not.toContain('沒有送出')
  })

  it('換成猜得出的檔：訊息不留在新檔下面', async () => {
    await rejected(ONE_PHONE)
    await choose(ONE_EMAIL)
    await screen.findByRole('button', { name: /^加入 2 個 email/ })
    expect(main()).not.toContain('沒有送出')
  })

  it('換編碼：訊息清掉', async () => {
    await rejected({ content: BIG5_ONE })
    await press('改用 UTF-8 讀')
    await waitFor(() => expect(typeText()).toBe('請選擇'))
    await userEvent.selectOptions(typeBox(), 'PHONE')
    await screen.findByRole('button', { name: /^加入 2 / })
    expect(main()).not.toContain('沒有送出')
  })
})

describe('先前結果不明', () => {
  const NOT_YET = '查過了，上傳紀錄裡還沒有剛才那一批。'

  it('結果不明時不能改；查過之後換檔，種類重新猜，再送前仍要查', async () => {
    let fail = true
    const w = await openUpload((x) =>
      x.on('POST', IMPORTS, () => (fail ? problem(500, 'INTERNAL_ERROR') : json({}, 500))))
    await choose(ONE_PHONE)
    await userEvent.click(radios()[0])
    await userEvent.selectOptions(typeBox(), 'PHONE')
    await press(/^加入 2 /)
    await waitFor(() => expect(main()).toContain('不確定有沒有加入'))
    expect(typeBox().disabled || typeBox().closest('fieldset[disabled]') !== null).toBe(true)
    expect(button('換一個檔案').getAttribute('aria-disabled')).toBe('true')
    await press('查結果')
    await waitFor(() => expect(main()).toContain(NOT_YET))

    await choose(ONE_UNKNOWN)
    await expectState(w, ONE_UNKNOWN)
    await choose(ONE_EMAIL)
    await expectState(w, ONE_EMAIL)
    await waitFor(() => expect(main()).toContain(NOT_YET))

    fail = false
    const reads = w.calls('GET', IMPORTS).length
    await press('再送一次')
    await waitFor(() => expect(w.calls('POST', IMPORTS)).toHaveLength(2))
    expect(w.calls('GET', IMPORTS).length).toBeGreaterThan(reads)
    expect(w.calls('POST', IMPORTS)[1].body).toMatchObject({ type: 'EMAIL', values: ['ea@example.com', 'eb@example.com'] })
  })
})

describe('F-21 很長的欄名', () => {
  const LONG = 'customer_marketing_consent_email_address.primary_value'

  it('欄名在底線、句點後面可以換行，文字不變；範例完整放在旁邊', async () => {
    await openUpload()
    await choose({ content: `${LONG},x\nla@example.com,1\n` })
    const name = radios()[0].closest('label')!.querySelector('b')!
    expect(name.textContent).toBe(LONG)
    expect(name.querySelectorAll('wbr')).toHaveLength(LONG.split(/(?<=[._])/).length - 1)
    expect(radios()[0].closest('label')!.textContent).toContain('la@example.com')
  })
})
