// @vitest-environment jsdom
/** 驗收條件 3：上傳名單的預覽、選欄、人數加減、檔案列號、原值不寫進 log、送出與失敗。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  IMP3, IMPORTS, UNSURE, armTimeout, button, expectNoIds, hasButton, importResult, json, main, off, open, press, problem, query,
  resetAll, screen, sees, userEvent, waitFor, type Call, type Role, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const PREVIEW = `${IMPORTS}/preview`
const NAME = '退訂-12月第四週.csv'
/** 檔案列：1 欄名、2 正常、3 引號內換行的說明、4 格式不對、5 空白格、6 重複 */
const CSV = [
  '姓名,Email Address,備註',
  '黃怡君,yijun@example.com,a',
  '"吳\n家豪",wu@example.com,"兩行\n說明"',
  '陳美惠,amy@@example.com,b',
  '張三,,c',
  '李四,YIJUN@example.com,d',
].join('\r\n') + '\r\n'

const user = () => userEvent.setup({ applyAccept: false })
const input = () => waitFor(() => {
  const el = document.querySelector<HTMLInputElement>('input[type="file"]')
  expect(el).not.toBeNull()
  return el!
})
async function choose(content: string | Uint8Array<ArrayBuffer>, name = NAME) {
  await user().upload(await input(), new File([content], name, { type: 'text/csv' }))
}
async function openUpload(opts: { role?: Role; before?: (w: World) => void } = {}) {
  const w = open({ role: opts.role ?? 'EDITOR', path: '/suppressions/import', before: opts.before })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  return w
}
const column = (name: RegExp) => screen.findByRole('radio', { name })
const typeBox = () => screen.getByRole('combobox', { name: '這一欄是什麼' }) as HTMLSelectElement
async function pickEmail() {
  await userEvent.click(await column(/Email Address/))
  await userEvent.selectOptions(typeBox(), 'email')
}
type Body = { type: string; values: string[]; file_name?: string; note?: string }
const sent = (c: Call) => c.body as Body
const lastPreview = (w: World) => sent(w.calls('POST', PREVIEW).at(-1)!)
const add = (count: number | string = '[\\d,]+') => new RegExp(`^加入 ${count} 個 email$`)
async function ready(w: World) {
  await choose(CSV)
  await pickEmail()
  await waitFor(() => expect(w.calls('POST', PREVIEW).length).toBeGreaterThan(0))
  await screen.findByRole('button', { name: add(2) })
}

describe('角色', () => {
  it('檢視者直接開網址：整頁說明、不打上傳 API', async () => {
    const w = open({ role: 'VIEWER', path: '/suppressions/import' })
    await screen.findByRole('heading', { name: '你的角色不能上傳名單' })
    expect(screen.getByRole('link', { name: '回封鎖名單' }).getAttribute('href')).toBe('/suppressions')
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(w.api.calls.filter((c) => c.path.startsWith(IMPORTS))).toEqual([])
  })

  it('管理員也能上傳', async () => {
    await openUpload({ role: 'ADMIN' })
    expect(await input()).toBeTruthy()
  })
})

describe('預覽與人數', () => {
  it('只送選的那一欄（不含欄名、空白格照送），加減對得起來', async () => {
    const w = await openUpload()
    expect(main()).toContain('選好檔案和欄位，這裡會先算給你看')
    await ready(w)
    expect(lastPreview(w)).toEqual({
      type: 'EMAIL', values: ['yijun@example.com', 'wu@example.com', 'amy@@example.com', '', 'YIJUN@example.com'],
    })
    expect(main()).toMatch(/檔案裡共\s*5/)
    expect(main()).toMatch(/重複[^−-]*[−-]\s*1/)
    expect(main()).toMatch(/略過\s*[−-]\s*2/)
    expect(main()).toMatch(/會加入\s*2/)
    expect(main()).toContain('中文編碼 UTF-8')
    expect(w.calls('POST', IMPORTS)).toHaveLength(0)
    expectNoIds()
  })

  it('欄名像 email 時，選欄後類型先選好', async () => {
    const w = await openUpload()
    await choose(CSV)
    await userEvent.click(await column(/Email Address/))
    await waitFor(() => expect(typeBox().selectedOptions[0].textContent).toBe('email'))
    await waitFor(() => expect(w.calls('POST', PREVIEW).length).toBeGreaterThan(0))
  })

  it('格式不對的列用檔案列號與原值（欄名列算一列、引號內換行不另算）', async () => {
    const w = await openUpload()
    await ready(w)
    await sees(/格式不對的\s*2\s*列/)
    const items = screen.getAllByRole('listitem').map((li) => (li.textContent ?? '').replace(/\s+/g, ' '))
    expect(items.some((t) => /第\s*4\s*列/.test(t) && t.includes('amy@@example.com'))).toBe(true)
    expect(items.some((t) => /第\s*5\s*列/.test(t) && t.includes('（空白）'))).toBe(true)
  })

  it('沒有欄名列：第一列就是資料、列號不加一；勾「第一列是欄名」後排除', async () => {
    const w = await openUpload()
    await choose('0912345678,台北\n0922333444,台中\nabc,台北\n', '門市退訂.csv')
    await userEvent.click(await column(/第 1 欄/))
    await userEvent.selectOptions(typeBox(), '手機')
    await waitFor(() => expect(lastPreview(w)).toEqual({ type: 'PHONE', values: ['0912345678', '0922333444', 'abc'] }))
    await sees(/第\s*3\s*列/)
    const box = screen.getByRole('checkbox', { name: /第一列是欄名/ }) as HTMLInputElement
    expect(box.checked).toBe(false)
    await userEvent.click(box)
    await waitFor(() => expect(lastPreview(w).values).toEqual(['0922333444', 'abc']))
  })

  it('格式不對超過 100 列：不寫成全部列出', async () => {
    await openUpload()
    const rows = Array.from({ length: 150 }, (_, i) => `壞資料${i}`)
    await choose(['Email', 'ok@example.com', ...rows].join('\n'))
    await userEvent.click(await column(/Email/))
    await userEvent.selectOptions(typeBox(), 'email')
    await sees(/格式不對的\s*150\s*列/)
    expect(main()).toMatch(/100\s*列/)
    expect(hasButton(/看其他 14[0-9] 列/)).toBe(false)
  })

  it('換欄後丟掉舊的回應', async () => {
    let release: (r: Response) => void = () => {}
    let n = 0
    const w = await openUpload({
      before: (x) => x.on('POST', PREVIEW, (c) => {
        if (n++ === 0) return new Promise<Response>((r) => { release = r })
        return json(importResult(sent(c).type, sent(c).values))
      }),
    })
    await choose('Email,Phone\na@example.com,0912345678\nb@example.com,0922333444\n,0933555666\n')
    await userEvent.click(await column(/Email/))
    await userEvent.selectOptions(typeBox(), 'email')
    await waitFor(() => expect(w.calls('POST', PREVIEW)).toHaveLength(1))
    await userEvent.click(await column(/Phone/))
    await userEvent.selectOptions(typeBox(), '手機')
    await screen.findByRole('button', { name: /^加入 3 個/ })
    release(json(importResult('EMAIL', ['a@example.com'])))
    await new Promise((r) => setTimeout(r, 50))
    expect(hasButton(/^加入 1 個/)).toBe(false)
    expect(button(/^加入 3 個/)).toBeTruthy()
  })

  it('沒有一個能用：提醒選錯欄，不能加入', async () => {
    const w = await openUpload()
    await choose(CSV)
    await userEvent.click(await column(/姓名/))
    await userEvent.selectOptions(typeBox(), 'email')
    await sees(/沒有任何 email/)
    expect(main()).toContain('是不是選錯欄了')
    const go = button(/^加入/)
    expect(off(go)).toBe(true)
    await userEvent.click(go)
    expect(w.calls('POST', IMPORTS)).toHaveLength(0)
  })

  it('預覽算不出來：不能加入，再算一次後恢復', async () => {
    const w = await openUpload({ before: (x) => x.on('POST', PREVIEW, () => problem(500, 'INTERNAL_ERROR')) })
    await choose(CSV)
    await pickEmail()
    await sees('現在算不出來')
    expect(main()).toContain('還沒有封鎖任何人')
    for (const b of screen.queryAllByRole('button', { name: /^加入/ })) expect(off(b)).toBe(true)
    w.off()
    await press('再算一次')
    await screen.findByRole('button', { name: add(2) })
  })

  it('人數與按鈕的 DOM 順序在格式不對的列之前（單欄版面）', async () => {
    const w = await openUpload()
    await ready(w)
    const bad = await screen.findByRole('heading', { name: /格式不對的/ })
    expect(button(add(2)).compareDocumentPosition(bad) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: '看明細' })).toBeTruthy()
  })
})

describe('檔案問題（在瀏覽器擋下）', () => {
  const noCall = (w: World) => expect(w.api.calls.filter((c) => c.path.startsWith(IMPORTS))).toEqual([])

  it.each([
    ['不是 CSV', 'PK\u0003\u0004', '退訂名單.xlsx', /讀不懂這個檔案/],
    ['空檔', '', '退訂-12月.csv', /這個檔案沒有內容/],
    ['超過 50,000 列', `email\n${'a@example.com\n'.repeat(50001)}`, 'big.csv', /一次最多 50,000 列/],
  ])('%s', async (_n, content, name, want) => {
    const w = await openUpload()
    await choose(content, name)
    await sees(want)
    noCall(w)
  })

  it('Big5 自動判斷，可改用 UTF-8 讀', async () => {
    await openUpload()
    // 「姓名,手機」的 Big5
    const head = [0xa9, 0x6d, 0xa6, 0x57, 0x2c, 0xa4, 0xe2, 0xbe, 0xf7, 0x0a]
    const rest = [...'a,0912345678\nb,0922333444\n'].map((c) => c.charCodeAt(0))
    await choose(new Uint8Array([...head, ...rest]))
    await column(/手機/)
    expect(main()).toContain('中文編碼 Big5')
    await press(/改用 UTF-8 讀/)
    await sees('中文編碼 UTF-8')
  })
})

describe('送出', () => {
  it('帶檔名與說明；結果寫認得與還不認得、焦點到結果標題、有「看這一批」', async () => {
    const w = await openUpload()
    await ready(w)
    await userEvent.type(screen.getByRole('textbox', { name: /^說明/ }), 'EDM 退訂')
    await press(add(2))
    const heading = await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(sent(w.calls('POST', IMPORTS)[0])).toMatchObject({ type: 'EMAIL', file_name: NAME, note: 'EDM 退訂' })
    expect(sent(w.calls('POST', IMPORTS)[0]).values).toHaveLength(5)
    expect(main()).toContain('還不認得')
    expect(main()).not.toContain('不會收到任何訊息')
    expect(screen.getByRole('link', { name: '看這一批' }).getAttribute('href')).toContain(`import_id=${IMP3}`)
    await userEvent.click(screen.getByRole('link', { name: '看這一批' }))
    await waitFor(() => expect(query().get('import_id')).toBe(IMP3))
  })

  it('送出中不能重複送', async () => {
    const w = await openUpload({ before: (x) => x.on('POST', IMPORTS, () => new Promise<Response>(() => {})) })
    await ready(w)
    await press(add(2))
    const busy = await screen.findByRole('button', { name: /加入中/ })
    await userEvent.click(busy)
    expect(w.calls('POST', IMPORTS)).toHaveLength(1)
  })

  it('原值不寫進 log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k))
    const w = await openUpload()
    await ready(w)
    await press(add(2))
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    const logged = spies.flatMap((s) => s.mock.calls).map((a) => a.map(String).join(' ')).join('\n')
    expect(logged).not.toMatch(/amy@@example|yijun@|wu@example/i)
  })

  it.each(UNSURE)('%s：不確定有沒有加入，查完沒有才給再送', async (_n, fail) => {
    const w = await openUpload({ before: (x) => x.on('POST', IMPORTS, fail) })
    await ready(w)
    armTimeout()
    await press(add(2))
    await sees('不確定有沒有加入')
    expect(hasButton(/^再送一次$/)).toBe(false)
    for (const b of screen.queryAllByRole('button', { name: add() })) expect(off(b)).toBe(true)
    await press('查結果')
    await sees('上傳紀錄裡還沒有剛才那一批')
    w.off()
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(w.calls('POST', IMPORTS)).toHaveLength(2)
  })

  it('查結果發現已經加入：不寫沒有加入、不給再送', async () => {
    const w = await openUpload()
    w.on('POST', IMPORTS, (c) => {
      const b = sent(c)
      const r = importResult(b.type, b.values)
      w.imports = [{
        import_id: IMP3, type: b.type, file_name: b.file_name ?? null, note: b.note ?? null, total: r.total, added: r.added,
        duplicated: r.duplicated, invalid: r.invalid, active_count: r.added,
        created_by: { user_id: '01JD0USER0000000000000001', display_name: '陳小美' }, created_at: new Date().toISOString(),
      }, ...w.imports]
      return problem(504, 'GATEWAY_TIMEOUT')
    })
    await ready(w)
    await press(add(2))
    await press('查結果')
    await sees(/已(經)?加入/)
    expect(main()).not.toMatch(/上傳紀錄裡還沒有剛才那一批|不確定有沒有加入/)
    expect(hasButton(/^再送一次$/)).toBe(false)
  })

  it('查結果也失敗：仍是不確定，不給再送', async () => {
    const w = await openUpload()
    await ready(w)
    // 只讓送出之後的讀取失敗；送出前那次照常
    w.on('POST', IMPORTS, () => {
      w.on('GET', IMPORTS, () => problem(500, 'INTERNAL_ERROR'))
      return problem(500, 'INTERNAL_ERROR')
    })
    await press(add(2))
    await screen.findByRole('button', { name: '查結果' })
    const before = w.calls('GET', IMPORTS).length
    await press('查結果')
    await waitFor(() => expect(w.calls('GET', IMPORTS).length).toBeGreaterThan(before))
    expect(main()).not.toContain('上傳紀錄裡還沒有剛才那一批')
    expect(hasButton(/^再送一次$/)).toBe(false)
  })

  it('403 FORBIDDEN：寫角色不能上傳', async () => {
    const w = await openUpload({ before: (x) => x.on('POST', IMPORTS, () => problem(403, 'FORBIDDEN')) })
    await ready(w)
    await press(add(2))
    await sees('沒有加入，你的角色不能上傳名單')
  })

  it('403 CSRF_INVALID：不可說角色變了', async () => {
    const w = await openUpload({ before: (x) => x.on('POST', IMPORTS, () => problem(403, 'CSRF_INVALID')) })
    await ready(w)
    await press(add(2))
    await sees(/重新整理/)
    expect(main()).not.toContain('角色')
  })
})
