// @vitest-environment jsdom
/** 送出沒有回應之後的查結果與再送（仲裁 suppression-list-ui.ruling.md），與只有一列的檔 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EDITOR, IMPORTS, button, hasButton, imp, importResult, main, open, press, problem, resetAll, screen, sees, userEvent, waitFor,
  type Call, type World,
} from '../../acceptance/suppression-list-ui/fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const PREVIEW = `${IMPORTS}/preview`
const NAME = '名單.csv'
/** A、B 兩欄人數不同；A、C 兩欄人數相同、內容不同 */
const CSV = 'A,B,C\na@example.com,x@example.com,c@example.com\nb@example.com,,d@example.com\n'
type Body = { type: string; values: string[]; file_name?: string; note?: string }

const input = () => waitFor(() => {
  const el = document.querySelector<HTMLInputElement>('input[type="file"]')
  expect(el).not.toBeNull()
  return el!
})
async function openUpload(content: string) {
  const w = open({ role: 'EDITOR', path: '/suppressions/import' })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  await userEvent.upload(await input(), new File([content], NAME, { type: 'text/csv' }))
  return w
}
const add = () => screen.getByRole('button', { name: /^加入 [\d,]+ 個/ })
async function column(name: 'A' | 'B' | 'C') {
  await userEvent.click(await screen.findByRole('radio', { name: new RegExp(`^${name}`) }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'email')
  // 查過沒有加入之後，送出鈕叫「再送一次」
  await screen.findByRole('button', { name: /^(加入 [\d,]+ 個|再送一次)/ })
}
const gateway = () => problem(504, 'GATEWAY_TIMEOUT')
const posts = (w: World) => w.calls('POST', IMPORTS)
/** 第 n 次送出的那一份晚一步寫入 */
function written(w: World, n: number) {
  const body = (posts(w)[n] as Call).body as Body
  const r = importResult(body.type, body.values)
  w.imports = [
    imp({
      import_id: `01JG0MPRT0000000000000009${w.imports.length}`, type: body.type, file_name: body.file_name ?? null, note: body.note ?? null,
      total: r.total, added: r.added, duplicated: r.duplicated, invalid: r.invalid, active_count: r.added,
      created_by: { user_id: EDITOR.user_id, display_name: EDITOR.display_name },
    }),
    ...w.imports,
  ]
}
async function unsureSend(w: World) {
  w.on('POST', IMPORTS, gateway)
  await userEvent.click(add())
  await sees('不確定有沒有加入')
}
async function checkNothing() {
  await press('查結果')
  await sees('上傳紀錄裡還沒有剛才那一批')
}
/** 先送第一欄沒回應、查無，改選第二欄再送也沒回應 */
async function twice(second: 'B' | 'C') {
  const w = await openUpload(CSV)
  await column('A')
  await unsureSend(w)
  await checkNothing()
  await column(second)
  await press('再送一次')
  await sees('不確定有沒有加入')
  expect(posts(w)).toHaveLength(2)
  return w
}
const title = () => screen.getByRole('heading', { level: 2, name: /已加入|認不出/ }).textContent
/** 右側卡片；分不出時整張不出現 */
const card = () => screen.queryByRole('region', { name: /(這次|先前那次)上傳/ })
function noCard() {
  expect(card()).toBeNull()
  expect(document.querySelector('.au-side')).toBeNull()
  expect(main()).not.toContain('這次上傳')
  expect(main()).not.toContain('檔案裡共')
}
function earlierCard() {
  expect(screen.getByRole('region', { name: '先前那次上傳' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: '這次上傳' })).toBeNull()
  expect(main()).not.toContain('這次上傳')
}
const link = () => screen.getByRole('link', { name: /到上傳紀錄查看|看這一批/ })

describe('送過兩份之後查結果', () => {
  it.each([
    ['寫入第一份', 0, /^先前送出的名單已加入 2 個 email$/],
    ['寫入第二份', 1, /^已加入 1 個 email$/],
  ])('人數不同、%s', async (_n, which, want) => {
    const w = await twice('B')
    written(w, which)
    await press('查結果')
    await screen.findByRole('heading', { name: want })
    if (which === 0) earlierCard()
    else expect(screen.getByRole('region', { name: '這次上傳' })).toBeTruthy()
  })

  it.each([0, 1])('人數相同、寫入第 %i 份：分不出', async (which) => {
    const w = await twice('C')
    written(w, which)
    await press('查結果')
    await screen.findByRole('heading', { name: '有名單加入了，認不出是哪一份' })
    expect(title()).not.toContain('已加入')
    noCard()
    expect(main()).not.toContain('已加入 2 個 email')
    expect(hasButton(/^再送一次$/)).toBe(false)
    expect(link().getAttribute('href')).toBe('/suppressions?tab=imports')
  })

  it('兩份都寫入：已加入並寫一共幾批', async () => {
    const w = await twice('C')
    written(w, 0)
    written(w, 1)
    await press('查結果')
    await screen.findByRole('heading', { name: '已加入 2 個 email' })
    expect(main()).toContain('剛才送出的，上傳紀錄裡一共查到 2 批。')
    expect(main()).not.toContain('上傳紀錄裡查得到這一批。')
    expect(link().getAttribute('href')).toBe('/suppressions?tab=imports')
  })

  it('查結果沒有、第一份晚到，再送一次先查到：不送第三次', async () => {
    const w = await twice('C')
    await checkNothing()
    written(w, 0)
    await press('再送一次')
    await screen.findByRole('heading', { name: '有名單加入了，認不出是哪一份' })
    noCard()
    expect(posts(w)).toHaveLength(2)
  })
})

describe('再送一次', () => {
  async function changedNote() {
    const w = await openUpload(CSV)
    await column('A')
    await unsureSend(w)
    await checkNothing()
    w.off()
    await userEvent.type(screen.getByRole('textbox', { name: /^說明/ }), '新的說明')
    return w
  }

  it('改了說明、第一次晚一步寫入：寫最後那一份還不在紀錄裡', async () => {
    const w = await changedNote()
    written(w, 0)
    await press('再送一次')
    await sees('最後那一份還不在上傳紀錄裡')
    expect(title()).toBe('先前送出的名單已加入 2 個 email')
    earlierCard()
    expect(posts(w)).toHaveLength(1)
  })

  it('再送前的查詢失敗（沒有送出），第一份晚到：查結果寫只查到先前的', async () => {
    const w = await changedNote()
    w.on('GET', IMPORTS, () => problem(500, 'INTERNAL_ERROR'))
    await press('再送一次')
    await sees('不確定有沒有加入')
    expect(posts(w)).toHaveLength(1)
    w.off()
    written(w, 0)
    await press('查結果')
    await sees('最後那一份還不在上傳紀錄裡')
    earlierCard()
  })

  it.each([
    [400, 'VALIDATION_FAILED'],
    [403, 'FORBIDDEN'],
    [403, 'CSRF_INVALID'],
  ])('再送被 %i %s 拒絕後仍記得第一份', async (status, code) => {
    const w = await changedNote()
    w.on('POST', IMPORTS, () => problem(status, code))
    await press('再送一次')
    await waitFor(() => expect(main()).toMatch(/沒有送出|沒有加入，你的角色/))
    const sent = posts(w).length
    written(w, 0)
    await userEvent.click(add())
    await sees('最後那一份還不在上傳紀錄裡')
    expect(posts(w)).toHaveLength(sent)
    earlierCard()
    expect(button('再上傳一份')).toBeTruthy()
  })
})

describe('只有一列的檔', () => {
  it.each(['Email\n', '姓名,手機\n'])('%s 只有欄名：擋下', async (content) => {
    await openUpload(content)
    await sees('只有欄名，沒有名單')
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
  })

  it('認不出是欄名：當資料送出；勾了欄名就擋下', async () => {
    const w = await openUpload('VIP-A1\n')
    await userEvent.click(await screen.findByRole('radio'))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'MEMBER_ID')
    const box = screen.getByRole('checkbox', { name: /第一列是欄名/ }) as HTMLInputElement
    expect(box.checked).toBe(false)
    await waitFor(() => expect((w.calls('POST', PREVIEW).at(-1)?.body as Body | undefined)?.values).toEqual(['VIP-A1']))
    await waitFor(() => expect(add()).toBeTruthy())
    await userEvent.click(box)
    await sees('只有欄名，沒有名單')
  })
})
