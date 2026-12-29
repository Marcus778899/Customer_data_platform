// @vitest-environment jsdom
/** 回歸（qa 第 1 輪、architect 審查）：上傳沒有回應時不可認錯批次、不可沒查就重送；第一列可取消當欄名；讀不懂的檔與試算錯誤照實說。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EDITOR, IMP3, IMPORTS, button, hasButton, imp, importResult, main, off, open, press, problem, resetAll, screen, sees, userEvent, waitFor,
  type Call, type Imp, type World,
} from './fixtures'

beforeEach(resetAll)
afterEach(resetAll)

const PREVIEW = `${IMPORTS}/preview`
const NAME = '退訂-12月第四週.csv'
/** 兩欄都是 2 個有效 email */
const CSV = 'Email,備用\na@example.com,c@example.com\nb@example.com,d@example.com\n'

type Body = { type: string; values: string[]; file_name?: string; note?: string }
const sent = (c: Call) => c.body as Body
const posts = (w: World) => w.calls('POST', IMPORTS)
const sleep = () => new Promise((r) => setTimeout(r, 100))
const input = () => waitFor(() => {
  const el = document.querySelector<HTMLInputElement>('input[type="file"]')
  expect(el).not.toBeNull()
  return el!
})
async function choose(content: string, name = NAME) {
  await userEvent.setup({ applyAccept: false }).upload(await input(), new File([content], name, { type: 'text/csv' }))
}
async function openUpload(before?: (w: World) => void) {
  const w = open({ role: 'EDITOR', path: '/suppressions/import', before })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  return w
}
const radio = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement
const typeBox = () => screen.getByRole('combobox', { name: '這一欄是什麼' }) as HTMLSelectElement
const noteBox = () => screen.getByRole('textbox', { name: /^說明/ }) as HTMLInputElement
const headerBox = () => screen.getByRole('checkbox', { name: /第一列是欄名/ }) as HTMLInputElement
async function ready(before?: (w: World) => void) {
  const w = await openUpload(before)
  await choose(CSV)
  await userEvent.click(await screen.findByRole('radio', { name: /Email/ }))
  await userEvent.selectOptions(typeBox(), 'email')
  await screen.findByRole('button', { name: /^加入 2 個 email$/ })
  return w
}
/** 照送出內容做出來的一批（跟預覽數字相同） */
function batchOf(body: Body, over: Partial<Imp> = {}): Imp {
  const r = importResult(body.type, body.values)
  return imp({
    import_id: IMP3, type: body.type, file_name: body.file_name ?? null, note: body.note ?? null, total: r.total, added: r.added,
    duplicated: r.duplicated, invalid: r.invalid, active_count: r.added,
    created_by: { user_id: EDITOR.user_id, display_name: EDITOR.display_name }, created_at: new Date().toISOString(),
    ...over,
  })
}
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString()
/** 一分鐘前同一人用同檔名、同列數傳過的另一批（內容不同，紀錄上看不出來） */
const previous = () => batchOf({ type: 'EMAIL', values: ['x@example.com', 'y@example.com'], file_name: NAME }, { import_id: '01JG0MPRT00000000000000002', created_at: ago(60) })
const gateway = () => problem(504, 'GATEWAY_TIMEOUT')
/** 送出沒有回應且沒寫入 */
async function lost(w: World) {
  w.on('POST', IMPORTS, gateway)
  await press(/^加入 2 個 email$/)
  await sees('不確定有沒有加入')
}
const claimsAdded = () => screen.queryByRole('heading', { name: /已加入/ })

describe('查結果不認錯批次', () => {
  it('前一批同檔名、同列數、數字也相同，這次沒寫入：寫沒有加入', async () => {
    const w = await ready((x) => { x.imports = [previous()] })
    await lost(w)
    await press('查結果')
    await sees('上傳紀錄裡還沒有剛才那一批')
    expect(claimsAdded()).toBeNull()
  })

  it('送出後才出現、但加入數跟預覽不同的批次不算', async () => {
    const w = await ready()
    w.on('POST', IMPORTS, (c) => {
      w.imports = [batchOf(sent(c), { added: 1, invalid: 1, active_count: 1 }), ...w.imports]
      return gateway()
    })
    await press(/^加入 2 個 email$/)
    await press('查結果')
    await sees('上傳紀錄裡還沒有剛才那一批')
    expect(claimsAdded()).toBeNull()
  })

  it('使用者電腦比伺服器快 3 分鐘，其實寫入了：認得出來、不給再送', async () => {
    const w = await ready()
    w.on('POST', IMPORTS, (c) => {
      w.imports = [batchOf(sent(c), { created_at: ago(180) }), ...w.imports]
      return gateway()
    })
    await press(/^加入 2 個 email$/)
    await press('查結果')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(main()).not.toContain('上傳紀錄裡還沒有剛才那一批')
    expect(hasButton(/^再送一次$/)).toBe(false)
  })

  it('反向（目前就通過）：原本沒有任何批次，寫入了就認得', async () => {
    const w = await ready((x) => { x.imports = [] })
    w.on('POST', IMPORTS, (c) => {
      w.imports = [batchOf(sent(c))]
      return gateway()
    })
    await press(/^加入 2 個 email$/)
    await press('查結果')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
  })

  it('送出前讀不到最新一批：照常送出，之後不猜，停在不確定並給上傳紀錄連結', async () => {
    const w = await ready((x) => {
      x.imports = [previous()]
      // 只讓送出之前的讀取失敗
      x.on('GET', IMPORTS, () => (posts(x).length === 0 ? problem(500, 'INTERNAL_ERROR') : new Response(JSON.stringify({ items: x.imports, next_cursor: null }))))
    })
    await lost(w)
    expect(posts(w)).toHaveLength(1)
    const check = screen.queryByRole('button', { name: '查結果' })
    if (check) await userEvent.click(check)
    await sleep()
    expect(claimsAdded()).toBeNull()
    expect(main()).not.toContain('上傳紀錄裡還沒有剛才那一批')
    expect(main()).toContain('不確定有沒有加入')
    expect(hasButton(/^再送一次$/)).toBe(false)
    const links = screen.getAllByRole('link', { name: /上傳紀錄/ })
    expect(links.some((a) => a.getAttribute('href')!.includes('tab=imports'))).toBe(true)
  })
})

describe('不確定期間鎖住選項', () => {
  // :disabled 也算外層 fieldset 停用
  const locked = (el: HTMLInputElement | HTMLSelectElement) => el.matches(':disabled') || ('readOnly' in el && el.readOnly)

  it.each([
    ['選欄', async () => { expect(locked(radio(/備用/))).toBe(true); await userEvent.click(radio(/備用/)) }],
    ['類型', async () => { expect(locked(typeBox())).toBe(true); await userEvent.selectOptions(typeBox(), '手機') }],
    ['欄名列', async () => { expect(locked(headerBox())).toBe(true); await userEvent.click(headerBox()) }],
    ['說明', async () => { expect(locked(noteBox())).toBe(true); await userEvent.type(noteBox(), '改一下') }],
    ['換檔', async () => {
      expect((await input()).disabled).toBe(true)
      expect(off(button('換一個檔案'))).toBe(true)
      await choose('Email\nz@example.com\n', '別的.csv')
    }],
  ] as [string, () => Promise<void>][])('%s：改不了，仍要先查結果', async (_n, change) => {
    const w = await ready()
    await lost(w)
    await change()
    await sleep()
    expect(main()).toContain('不確定有沒有加入')
    expect(button('查結果')).toBeTruthy()
    for (const b of screen.queryAllByRole('button', { name: /^加入/ })) expect(off(b)).toBe(true)
    expect(posts(w)).toHaveLength(1)
  })
})

describe('再送一次', () => {
  async function notAdded() {
    const w = await ready()
    await lost(w)
    await press('查結果')
    await sees('上傳紀錄裡還沒有剛才那一批')
    w.off()
    return w
  }

  it('再送之前查到第一次已經寫入：直接顯示已加入，不送第二次', async () => {
    const w = await notAdded()
    w.imports = [batchOf(sent(posts(w)[0])), ...w.imports]
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(posts(w)).toHaveLength(1)
  })

  it('查完後改了說明：送出的是新的說明', async () => {
    const w = await notAdded()
    await userEvent.type(noteBox(), '新的說明')
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(posts(w)).toHaveLength(2)
    expect(sent(posts(w)[1]).note).toBe('新的說明')
  })
})

describe('第一列被猜成欄名', () => {
  it.each([
    ['會員編號', 'MEMBER_ID', ['VIP-A1', 'VIP-B2', 'VIP-C3']],
    ['email 欄第一列是 n/a', 'EMAIL', ['n/a', 'a@example.com', 'b@example.com']],
  ])('%s：勾選框預先勾好、可取消，取消後第一筆也送出', async (_n, type, lines) => {
    const w = await openUpload()
    await choose(`${lines.join('\n')}\n`)
    await userEvent.click((await screen.findAllByRole('radio'))[0])
    await userEvent.selectOptions(typeBox(), type)
    expect(headerBox().checked).toBe(true)
    await userEvent.click(headerBox())
    await waitFor(() => expect(sent(w.calls('POST', PREVIEW).at(-1)!).values).toEqual(lines))
    await press(/^加入 [\d,]+ 個/)
    await waitFor(() => expect(posts(w)).toHaveLength(1))
    expect(sent(posts(w)[0]).values).toEqual(lines)
  })
})

describe('引號沒收尾的 CSV', () => {
  it('當成讀不懂的檔擋下，不少送', async () => {
    const w = await openUpload()
    await choose('email\na@example.com\n"b@example.com\nc@example.com\nd@example.com\n')
    await sees('讀不懂')
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(w.api.calls.filter((c) => c.path.startsWith(IMPORTS))).toEqual([])
  })
})

describe('上傳試算的 403、400', () => {
  it.each([
    ['403 FORBIDDEN', 403, 'FORBIDDEN', /角色/],
    ['403 CSRF_INVALID', 403, 'CSRF_INVALID', /重新整理/],
    ['400', 400, 'VALIDATION_FAILED', /重新整理/],
  ])('%s：不寫成伺服器暫時無法回應', async (_n, status, code, want) => {
    const w = await openUpload((x) => x.on('POST', PREVIEW, () => problem(status, code)))
    await choose(CSV)
    await userEvent.click(await screen.findByRole('radio', { name: /Email/ }))
    await userEvent.selectOptions(typeBox(), 'email')
    await waitFor(() => expect(w.calls('POST', PREVIEW).length).toBeGreaterThan(0))
    await sees(want)
    expect(main()).not.toContain('暫時無法回應')
    if (code !== 'FORBIDDEN') expect(main()).not.toContain('角色')
    for (const b of screen.queryAllByRole('button', { name: /^加入/ })) expect(off(b)).toBe(true)
    expect(posts(w)).toHaveLength(0)
  })
})
