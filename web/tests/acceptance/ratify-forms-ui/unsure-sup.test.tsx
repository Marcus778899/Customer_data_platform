// @vitest-environment jsdom
/**
 * 結果不明：解除一人、整批解除（上傳批、退訂欄位批）、指定、移除、上傳、標記封鎖（U-1～U-3、A10、A11）。
 * 後端照 docs/contracts/suppression.md（沿用 suppression-list-ui 的有狀態 mock）。
 *
 * 狀態表（列 = 送出的種類，每一列都跑）：
 *   第一次：斷線、500（結果不明）、400（確定沒送成）
 *   查結果（標記封鎖沒有這一步）：還沒看到、數量變了、斷線、500、400
 *   再送（已有一次不明）：400、403 CSRF_INVALID、403 FORBIDDEN、404、已經做過、斷線、500、連續兩次被拒絕
 *   關掉再打開：解除一人、整批解除記得先前那一次；上傳、指定、移除、標記見回報（規格沒寫）
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FIELD_OPT, FILE, IMPORTS, PID, SUP, button, dlg, dlgText, findDialog, fromField, hasButton, imp, importResult, manual, noDialog,
  offline, open, press, problem, removed, resetAll, rule, screen, sup, three, userEvent, waitFor, within, type World,
} from '../suppression-list-ui/fixtures'

beforeEach(resetAll)
afterEach(resetAll)

// ---------- 期望值 ----------
const tight = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')
const lead = (status: number) => (status === 0 ? '連線中斷，' : status >= 500 ? '伺服器暫時無法回應，' : '現在查不到結果，')
const reqId = (code: string) => `若持續發生，請回報請求編號${code}。`
const CHECKED = '查過了，還沒看到剛才那次的結果。'
const rejectedText = (verb: string) => `這次沒有送出。先前那一次的結果還沒看到，可以再按一次，不會重複${verb}。`
const FIRST_REJECTED = '沒有送出，請重新整理再試一次。'

type Fail = 'offline' | '500' | '400' | 'csrf' | 'forbidden'
const reply: Record<Fail, () => Response | Promise<Response>> = {
  offline: () => offline(),
  '500': () => problem(500, 'INTERNAL_ERROR'),
  '400': () => problem(400, 'VALIDATION_FAILED'),
  csrf: () => problem(403, 'CSRF_INVALID'),
  forbidden: () => problem(403, 'FORBIDDEN'),
}
const STATUS = { offline: 0, '500': 500, '400': 400 } as const

// ---------- 九種裡的對話框 ----------
interface Send {
  name: string
  verb: string
  /** 開到可以送出（表單填好） */
  start: () => Promise<{ w: World; reopen: () => Promise<void> }>
  post: RegExp
  /** 按目前的送出鈕 */
  submit: () => Promise<void>
  /** 查結果時讀的那一支 */
  read: RegExp
  /** 不確定那一句後面的話 */
  advice: string
  /** 查過還沒看到 */
  still: string
  gone: { code: string; want: string }
  role: string
  done: { code: string; want: RegExp }
  /** 「不說沒做成」 */
  notDone: RegExp
}

const reasonBox = () => within(dlg()).getByRole('textbox', { name: /解除原因/ }) as HTMLTextAreaElement
async function typeReason() {
  if (!reasonBox().value) await userEvent.type(reasonBox(), '客戶要求')
}
let batchNo = 0

const SENDS: Send[] = [
  {
    name: '解除一個人',
    verb: '解除',
    start: async () => {
      const w = open({ items: three() })
      const reopen = async () => {
        await userEvent.click((await screen.findAllByRole('button', { name: '解除「林志明」的封鎖' }))[0])
        await findDialog()
        await within(dlg()).findByRole('button', { name: '解除全部 3 筆' })
      }
      await reopen()
      return { w, reopen }
    },
    post: /\/lift$/,
    submit: async () => {
      await typeReason()
      await press('解除全部 3 筆', dlg())
    },
    read: /^\/api\/v1\/suppressions\/[^/]+$/,
    advice: '先查他現在的狀態，你填的原因會留著。',
    still: `${CHECKED}可以再按一次。`,
    gone: { code: 'SUPPRESSION_NOT_FOUND', want: '找不到這筆紀錄' },
    role: '你的角色已經不是管理員',
    done: { code: 'SUPPRESSION_LIFTED', want: /變動|已經解除/ },
    notDone: /沒有解除/,
  },
  {
    name: '整批解除一次上傳',
    verb: '解除',
    start: async () => {
      batchNo += 1
      const id = `01JG0MPRTU${String(batchNo).padStart(16, '0')}`
      const w = open({ path: '/suppressions?tab=imports', imports: [imp({ import_id: id })], items: [sup({ import_id: id }), sup({ import_id: id })] })
      const reopen = async () => {
        await press(`整批解除「${FILE}」`)
        await findDialog(/整批解除這次上傳/)
      }
      await reopen()
      return { w, reopen }
    },
    post: /\/lift$/,
    submit: async () => {
      await typeReason()
      const count = within(dlg()).getByRole('textbox', { name: /輸入筆數/ }) as HTMLInputElement
      if (!count.value) await userEvent.type(count, '3097')
      await press('解除 3,097 筆', dlg())
    },
    read: /^\/api\/v1\/suppressions$/,
    advice: '先查這一批還剩幾筆，你填的原因會留著。',
    still: `${CHECKED}這一批現在還有3,097筆，可以再按一次。`,
    gone: { code: 'SUPPRESSION_IMPORT_NOT_FOUND', want: '找不到這次上傳' },
    role: '你的角色已經不是管理員',
    done: { code: 'SUPPRESSION_LIFTED', want: /已經全部解除/ },
    notDone: /沒有解除/,
  },
  {
    name: '整批解除退訂欄位',
    verb: '解除',
    start: async () => {
      batchNo += 1
      const id = `01JG0RVEU${String(batchNo).padStart(17, '0')}`
      const w = open({ path: '/fields?tab=opt-out', rules: [removed({ rule_id: id })], items: [fromField({ rule_id: id })] })
      const reopen = async () => {
        await press('整批解除「舊版行銷同意」封鎖的 54 人')
        await findDialog(/整批解除這個退訂欄位封鎖的人/)
      }
      await reopen()
      return { w, reopen }
    },
    post: /\/lift$/,
    submit: async () => {
      await typeReason()
      const count = within(dlg()).getByRole('textbox', { name: /輸入人數/ }) as HTMLInputElement
      if (!count.value) await userEvent.type(count, '54')
      await press('解除 54 人', dlg())
    },
    read: /^\/api\/v1\/suppressions$/,
    advice: '先查這一批還剩幾筆，你填的原因會留著。',
    still: `${CHECKED}這一批現在還有54人，可以再按一次。`,
    gone: { code: 'SUPPRESSION_RULE_NOT_FOUND', want: '找不到這個退訂欄位' },
    role: '你的角色已經不是管理員',
    done: { code: 'SUPPRESSION_LIFTED', want: /已經全部解除/ },
    notDone: /沒有解除/,
  },
  {
    name: '指定退訂欄位',
    verb: '指定',
    start: async () => {
      const w = open({ path: '/fields?tab=opt-out' })
      const reopen = async () => {
        await press(/指定退訂欄位/)
        await findDialog('指定退訂欄位')
        const select = (await within(dlg()).findByRole('combobox', { name: /哪個欄位代表退訂/ })) as HTMLSelectElement
        await waitFor(() => expect([...select.options].some((o) => o.value === FIELD_OPT)).toBe(true))
        await userEvent.selectOptions(select, FIELD_OPT)
        await userEvent.click(within(dlg()).getByRole('radio', { name: '否' }))
        await within(dlg()).findByRole('button', { name: '指定並封鎖 1,208 人' })
      }
      await reopen()
      return { w, reopen }
    },
    post: /^\/api\/v1\/suppression-rules$/,
    submit: async () => {
      await press('指定並封鎖 1,208 人', dlg())
    },
    read: /^\/api\/v1\/suppression-rules$/,
    advice: '先查現在的狀態，你選的內容會留著。',
    still: `${CHECKED}「行銷同意」現在還不是退訂欄位，可以再按一次。`,
    gone: { code: 'FIELD_NOT_FOUND', want: '找不到這個欄位' },
    role: '你的角色已經不是管理員',
    done: { code: 'SUPPRESSION_RULE_EXISTS', want: /已經是退訂欄位/ },
    notDone: /沒有指定/,
  },
  {
    name: '移除指定',
    verb: '移除',
    start: async () => {
      const w = open({ path: '/fields?tab=opt-out', rules: [rule()] })
      const reopen = async () => {
        await press('移除退訂欄位「行銷同意」')
        await findDialog(/移除退訂欄位「行銷同意」/)
      }
      await reopen()
      return { w, reopen }
    },
    post: /\/remove$/,
    submit: async () => {
      await press('移除指定', dlg())
    },
    read: /^\/api\/v1\/suppression-rules$/,
    advice: '先查現在的狀態。',
    still: `${CHECKED}「行銷同意」現在還是退訂欄位，可以再按一次。`,
    gone: { code: 'SUPPRESSION_RULE_NOT_FOUND', want: '找不到這個退訂欄位' },
    role: '你的角色已經不是管理員',
    done: { code: 'SUPPRESSION_RULE_REMOVED', want: /已經移除了/ },
    notDone: /沒有移除/,
  },
]

const alertWith = (want: RegExp) =>
  [...dlg().querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')].find((e) => want.test(tight(e.textContent)))
async function said(want: RegExp) {
  await waitFor(() => expect(alertWith(want), `沒有「${want.source}」；對話框：${dlgText()}`).toBeTruthy(), { timeout: 3000 })
  return alertWith(want)!
}
const posts = (w: World, path: RegExp) => w.calls('POST', path).filter((c) => !c.path.endsWith('/preview'))
const block = (w: World, method: 'GET' | 'POST', path: RegExp, how: () => Response | Promise<Response>) => w.on(method, path, how)
const unsureText = (status: number, verb: string, advice: string) => `${lead(status)}不確定有沒有${verb}。${advice}`

/** 第一次不明 → 查結果還沒看到 */
async function unsureThenStill(s: Send) {
  const ctx = await s.start()
  block(ctx.w, 'POST', s.post, reply.offline)
  await s.submit()
  await said(/不確定有沒有/)
  ctx.w.off()
  await press('查結果', dlg())
  await said(/查過了/)
  return ctx
}
async function closeDialog() {
  await userEvent.click(button('取消', dlg()))
  await noDialog()
}

describe.each(SENDS)('$name', (s) => {
  it.each(['offline', '500'] as const)('U-1 送出 %s：開頭看原因', async (first) => {
    const { w } = await s.start()
    block(w, 'POST', s.post, reply[first])
    await s.submit()
    const e = await said(/不確定有沒有/)
    expect(tight(e.textContent)).toBe(unsureText(STATUS[first], s.verb, s.advice) + (first === '500' ? reqId('REQ-INTERNAL_ERROR') : ''))
    expect(e.getAttribute('role')).toBe('alert')
    expect(e.classList.contains('error')).toBe(true)
    expect(hasButton('查結果', dlg())).toBe(true)
  })

  it.each(['offline', '500', '400'] as const)('U-1 查結果又失敗（%s）：開頭換成這一次', async (again) => {
    const { w } = await s.start()
    block(w, 'POST', s.post, again === 'offline' ? reply['500'] : reply.offline)
    await s.submit()
    await said(/不確定有沒有/)
    block(w, 'GET', s.read, reply[again])
    await press('查結果', dlg())
    const request = again === 'offline' ? '' : reqId(again === '500' ? 'REQ-INTERNAL_ERROR' : 'REQ-VALIDATION_FAILED')
    await waitFor(() => expect(tight(alertWith(/不確定有沒有/)?.textContent)).toBe(unsureText(STATUS[again], s.verb, s.advice) + request))
    expect(posts(w, s.post)).toHaveLength(1)
  })

  it.each(['offline', '500'] as const)('A11 送出 %s 後查結果還沒看到：藍底說明、可以再按', async (first) => {
    const { w } = await s.start()
    block(w, 'POST', s.post, reply[first])
    await s.submit()
    await said(/不確定有沒有/)
    w.off()
    await press('查結果', dlg())
    const e = await said(/查過了/)
    expect(tight(e.textContent)).toBe(s.still)
    expect(e.getAttribute('role')).toBe('status')
    expect(e.classList.contains('info')).toBe(true)
    expect(posts(w, s.post)).toHaveLength(1)
    await s.submit()
    await noDialog()
    expect(posts(w, s.post)).toHaveLength(2)
  })

  it.each([['400', 'REQ-VALIDATION_FAILED'], ['csrf', 'REQ-CSRF_INVALID']] as const)(
    'U-3 不明之後再送被 %s 拒絕：黃底；再被拒絕一次也一樣',
    async (second, code) => {
      const { w } = await unsureThenStill(s)
      block(w, 'POST', s.post, reply[second])
      // CSRF_INVALID 時 client 會換 token 自動重送一次
      const each = second === 'csrf' ? 2 : 1
      for (const times of [1, 2]) {
        await s.submit()
        await waitFor(() => expect(posts(w, s.post)).toHaveLength(1 + times * each))
        const e = await said(/這次沒有送出/)
        expect(tight(e.textContent)).toBe(rejectedText(s.verb) + reqId(code))
        expect(e.getAttribute('role')).toBe('alert')
        expect(e.classList.contains('warn')).toBe(true)
        expect(tight(dlg().textContent)).not.toContain('重新整理')
      }
    },
  )

  it.each([
    ['角色被改', () => problem(403, 'FORBIDDEN'), s.role],
    ['404', () => problem(404, s.gone.code), s.gone.want],
  ] as const)('不明之後再送遇到%s：照各自的句子，不說沒做成', async (_n, fail, want) => {
    const { w } = await unsureThenStill(s)
    block(w, 'POST', s.post, fail)
    await s.submit()
    await waitFor(() => expect(dlgText()).toContain(want))
    expect(dlgText()).not.toMatch(s.notDone)
  })

  it('不明之後再送發現已經做過：不說沒做成', async () => {
    const { w } = await unsureThenStill(s)
    block(w, 'POST', s.post, () => problem(409, s.done.code))
    await s.submit()
    await waitFor(() => expect(dlgText()).toMatch(s.done.want))
    expect(dlgText()).not.toMatch(s.notDone)
  })

  it.each(['offline', '500'] as const)('不明之後再送又是 %s：回到「不確定」，開頭照原因', async (second) => {
    const { w } = await unsureThenStill(s)
    block(w, 'POST', s.post, reply[second])
    await s.submit()
    const e = await said(/不確定有沒有/)
    expect(tight(e.textContent)).toBe(unsureText(STATUS[second], s.verb, s.advice) + (second === '500' ? reqId('REQ-INTERNAL_ERROR') : ''))
  })

  it('沒有先前那一次：被拒絕仍是原句、紅底', async () => {
    const { w } = await s.start()
    block(w, 'POST', s.post, reply['400'])
    await s.submit()
    const e = await said(/沒有送出/)
    expect(tight(e.textContent)).toBe(FIRST_REJECTED + reqId('REQ-VALIDATION_FAILED'))
    expect(e.classList.contains('error')).toBe(true)
  })
})

describe.each(SENDS.slice(0, 3))('$name：關掉再打開', (s) => {
  it('再送被拒絕：仍記得先前那一次（U-3）', async () => {
    const { w, reopen } = await unsureThenStill(s)
    await closeDialog()
    await reopen()
    block(w, 'POST', s.post, reply['400'])
    await s.submit()
    const e = await said(/沒有送出/)
    expect(tight(e.textContent)).toBe(rejectedText(s.verb) + reqId('REQ-VALIDATION_FAILED'))
    expect(e.classList.contains('warn')).toBe(true)
  })
})

describe('A11 查結果時數量變了', () => {
  it('解除一人多了一筆：照既有的黃底說明，不寫「查過了」', async () => {
    const s = SENDS[0]
    const { w } = await s.start()
    block(w, 'POST', s.post, reply.offline)
    await s.submit()
    await said(/不確定有沒有/)
    w.off()
    w.add(manual())
    await press('查結果', dlg())
    await said(/又多了1筆/)
    expect(dlgText()).not.toContain('查過了')
  })

  it('整批解除剩的筆數變了：同一句寫新的數字，重打欄清空', async () => {
    const s = SENDS[1]
    const { w } = await s.start()
    block(w, 'POST', s.post, reply.offline)
    await s.submit()
    await said(/不確定有沒有/)
    w.off()
    w.imports = [{ ...w.imports[0], active_count: 1200 }]
    await press('查結果', dlg())
    const e = await said(/查過了/)
    expect(tight(e.textContent)).toBe(`${CHECKED}這一批現在還有1,200筆，可以再按一次。`)
    expect((within(dlg()).getByRole('textbox', { name: /輸入筆數 1,200/ }) as HTMLInputElement).value).toBe('')
    expect(within(e).getByText(/1,200\s*筆/).classList.contains('nw')).toBe(true)
  })

  it('409 之後的重讀不算「查結果」：不寫「查過了」', async () => {
    const s = SENDS[0]
    const { w } = await unsureThenStill(s)
    block(w, 'POST', s.post, () => problem(409, 'SUPPRESSION_CHANGED'))
    await s.submit()
    await said(/他的封鎖有變動/)
    expect(dlgText()).not.toContain('查過了')
  })
})

// ---------- 上傳名單（A10） ----------
const CSV = 'Email,備用\na@example.com,c@example.com\nb@example.com,d@example.com\n'
const ADD = '加入 2 個 email'
const IMPORT_PATH = /^\/api\/v1\/suppression-imports$/
const pageBox = (want: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('main [role="alert"], main [role="status"]')].find((e) => want.test(tight(e.textContent)))
async function onPage(want: RegExp) {
  await waitFor(() => expect(pageBox(want), `沒有「${want.source}」；畫面：${tight(document.querySelector('main')?.textContent)}`).toBeTruthy())
  return pageBox(want)!
}
const uploads = (w: World) => w.calls('POST', IMPORTS)
const reads = (w: World) => w.calls('GET', IMPORTS)

async function startUpload() {
  const w = open({ role: 'EDITOR', path: '/suppressions/import' })
  await screen.findByRole('heading', { level: 1, name: '上傳名單' })
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"]')
    expect(el).not.toBeNull()
    return el!
  })
  await userEvent.setup({ applyAccept: false }).upload(input, new File([CSV], '退訂.csv', { type: 'text/csv' }))
  await userEvent.click(await screen.findByRole('radio', { name: /Email/ }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'email')
  await screen.findByRole('button', { name: ADD })
  return w
}
const uploadUnsure = (status: number) => `${lead(status)}不確定有沒有加入`
const NOT_SEEN = '查過了，上傳紀錄裡還沒有剛才那一批。檔案和欄位都還在，可以再送一次：會先再查一遍，有就直接顯示結果。'
const AGAIN_REJECTED = '這次沒有送出。先前送出的那一次還沒看到，再按一次會先查一遍。'
const AGAIN_ROLE = '這次沒有加入，你的角色不能上傳名單。先前送出的那一次，請到上傳紀錄看。'

async function uploadStill() {
  const w = await startUpload()
  block(w, 'POST', IMPORT_PATH, reply.offline)
  await press(ADD)
  await onPage(/不確定有沒有加入/)
  w.off()
  await press('查結果')
  await onPage(/查過了/)
  return w
}

describe('上傳名單', () => {
  it.each(['offline', '500'] as const)('U-1 送出 %s：開頭看原因', async (first) => {
    const w = await startUpload()
    block(w, 'POST', IMPORT_PATH, reply[first])
    await press(ADD)
    const e = await onPage(/不確定有沒有加入/)
    expect(tight(e.textContent)).toBe(
      `${uploadUnsure(STATUS[first])}先查上傳紀錄，再決定要不要重送。` + (first === '500' ? reqId('REQ-INTERNAL_ERROR') : '') + '查結果',
    )
  })

  it.each(['offline', '500', '400'] as const)('U-1 查結果又失敗（%s）', async (again) => {
    const w = await startUpload()
    block(w, 'POST', IMPORT_PATH, again === 'offline' ? reply['500'] : reply.offline)
    await press(ADD)
    await onPage(/不確定有沒有加入/)
    block(w, 'GET', IMPORT_PATH, reply[again])
    await press('查結果')
    await waitFor(() => expect(tight(pageBox(/不確定有沒有加入/)?.textContent)).toContain(uploadUnsure(STATUS[again])))
    expect(uploads(w)).toHaveLength(1)
  })

  it('A10-1 查完沒有：藍底，再送一次會先查一遍', async () => {
    const w = await uploadStill()
    const e = await onPage(/查過了/)
    expect(tight(e.textContent)).toBe(NOT_SEEN)
    expect(e.getAttribute('role')).toBe('status')
    expect(e.classList.contains('info')).toBe(true)
    expect(document.querySelector('main')!.textContent).not.toContain('剛才沒有加入')
    const before = reads(w).length
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(reads(w).length).toBeGreaterThan(before)
    expect(uploads(w)).toHaveLength(2)
  })

  it.each([['400', 'REQ-VALIDATION_FAILED'], ['csrf', 'REQ-CSRF_INVALID']] as const)(
    'A10-2 再送被 %s 拒絕：黃底；按鈕照舊、按下去一樣先查',
    async (second, code) => {
      const w = await uploadStill()
      block(w, 'POST', IMPORT_PATH, reply[second])
      await press('再送一次')
      const e = await onPage(/這次沒有送出/)
      expect(tight(e.textContent)).toBe(AGAIN_REJECTED + reqId(code))
      expect(e.getAttribute('role')).toBe('alert')
      expect(e.classList.contains('warn')).toBe(true)
      const before = reads(w).length
      const sent = uploads(w).length
      await press(ADD)
      await waitFor(() => expect(uploads(w)).toHaveLength(sent + (second === 'csrf' ? 2 : 1)))
      expect(reads(w).length).toBeGreaterThan(before)
      expect(tight((await onPage(/這次沒有送出/)).textContent)).toBe(AGAIN_REJECTED + reqId(code))
    },
  )

  it('A10-3 再送時角色被改：黃底，上傳紀錄是連結', async () => {
    const w = await uploadStill()
    block(w, 'POST', IMPORT_PATH, reply.forbidden)
    await press('再送一次')
    const e = await onPage(/你的角色不能上傳名單/)
    expect(tight(e.textContent)).toBe(AGAIN_ROLE)
    expect(e.classList.contains('warn')).toBe(true)
    expect(within(e).getByRole('link', { name: /上傳紀錄/ }).getAttribute('href')).toContain('tab=imports')
    const before = reads(w).length
    await press(ADD)
    await waitFor(() => expect(uploads(w)).toHaveLength(3))
    expect(reads(w).length).toBeGreaterThan(before)
  })

  it.each(['offline', '500'] as const)('再送之後又是 %s：回到「不確定」', async (second) => {
    const w = await uploadStill()
    block(w, 'POST', IMPORT_PATH, reply[second])
    await press('再送一次')
    await waitFor(() => expect(tight(pageBox(/不確定有沒有加入/)?.textContent)).toContain(uploadUnsure(STATUS[second])))
  })

  it.each(['offline', '500', '400'] as const)('再送前的先查失敗（%s）：不送，開頭照原因', async (again) => {
    const w = await uploadStill()
    block(w, 'GET', IMPORT_PATH, reply[again])
    await press('再送一次')
    await waitFor(() => expect(tight(pageBox(/不確定有沒有加入/)?.textContent)).toContain(uploadUnsure(STATUS[again])))
    expect(uploads(w)).toHaveLength(1)
  })

  it('再送時第一次其實已經寫入：直接顯示結果，不送第二次', async () => {
    const w = await uploadStill()
    const body = uploads(w)[0].body as { type: string; values: string[]; file_name?: string; note?: string }
    const r = importResult(body.type, body.values)
    w.imports = [imp({
      import_id: '01JG0MPRT00000000000000009', type: body.type, file_name: body.file_name ?? null, note: body.note ?? null, total: r.total,
      added: r.added, duplicated: r.duplicated, invalid: r.invalid, active_count: r.added,
      created_by: { user_id: '01JD0USER0000000000000001', display_name: '陳小美' }, created_at: new Date().toISOString(),
    }), ...w.imports]
    await press('再送一次')
    await screen.findByRole('heading', { name: /已加入 2 個 email/ })
    expect(uploads(w)).toHaveLength(1)
  })

  it.each([
    ['400', FIRST_REJECTED],
    ['forbidden', '沒有加入，你的角色不能上傳名單'],
  ] as const)('沒有先前那一份（第一次就 %s）：原句、紅底', async (first, want) => {
    const w = await startUpload()
    block(w, 'POST', IMPORT_PATH, reply[first])
    await press(ADD)
    const e = await onPage(/沒有(送出|加入)/)
    expect(tight(e.textContent)).toContain(want)
    expect(e.classList.contains('error')).toBe(true)
    expect(tight(e.textContent)).not.toContain('先前')
  })
})

// ---------- 標記封鎖（U-2、U-3） ----------
const MARK = /^\/api\/v1\/suppressions$/
const markUnsure = (status: number) => `${lead(status)}不確定有沒有加入。你寫的說明還在。再按一次也不會重複加入。`
async function startMark() {
  const w = open({ role: 'EDITOR', path: `/customers/${PID}`, items: [] })
  await press(/加入封鎖名單/)
  await findDialog(/把「林志明」加入封鎖名單/)
  await userEvent.type(within(dlg()).getByRole('textbox', { name: /^說明/ }), '來電要求')
  return w
}
async function markOnce(first: 'offline' | '500') {
  const w = await startMark()
  block(w, 'POST', MARK, reply[first])
  await press('加入封鎖名單', dlg())
  await said(/不確定有沒有加入/)
  return w
}
const marks = (w: World) => w.calls('POST', SUP)

describe('標記封鎖', () => {
  it.each(['offline', '500'] as const)('U-2 送出 %s', async (first) => {
    await markOnce(first)
    const e = await said(/不確定有沒有加入/)
    expect(tight(e.textContent)).toBe(markUnsure(STATUS[first]) + (first === '500' ? reqId('REQ-INTERNAL_ERROR') : ''))
    expect(e.getAttribute('role')).toBe('alert')
    expect(e.classList.contains('error')).toBe(true)
    expect(button('再試一次', dlg())).toBeTruthy()
  })

  it.each([['400', 'REQ-VALIDATION_FAILED'], ['csrf', 'REQ-CSRF_INVALID']] as const)(
    'U-3 再試被 %s 拒絕：黃底，按鈕回到「加入封鎖名單」；再被拒絕也一樣',
    async (second, code) => {
      const w = await markOnce('offline')
      block(w, 'POST', MARK, reply[second])
      await press('再試一次', dlg())
      const each = second === 'csrf' ? 2 : 1
      for (const times of [1, 2]) {
        await waitFor(() => expect(marks(w)).toHaveLength(1 + times * each))
        const e = await said(/這次沒有送出/)
        expect(tight(e.textContent)).toBe(rejectedText('加入') + reqId(code))
        expect(e.classList.contains('warn')).toBe(true)
        if (times === 1) await press('加入封鎖名單', dlg())
      }
    },
  )

  it.each([
    ['角色被改', () => problem(403, 'FORBIDDEN'), '你的角色不能加入封鎖名單'],
    ['404', () => problem(404, 'PROFILE_NOT_FOUND'), '找不到這位客戶'],
  ] as const)('不明之後再試遇到%s：不說沒有加入', async (_n, fail, want) => {
    const w = await markOnce('500')
    block(w, 'POST', MARK, fail)
    await press('再試一次', dlg())
    await waitFor(() => expect(dlgText()).toContain(want))
    expect(dlgText()).not.toContain('沒有加入')
  })

  it.each(['offline', '500'] as const)('再試又是 %s：開頭照這一次', async (second) => {
    const w = await markOnce(second === 'offline' ? '500' : 'offline')
    block(w, 'POST', MARK, reply[second])
    await press('再試一次', dlg())
    await waitFor(() => expect(tight(alertWith(/不確定有沒有加入/)?.textContent)).toContain(markUnsure(STATUS[second])))
  })

  it('沒有先前那一次：被拒絕仍是原句、紅底', async () => {
    const w = await startMark()
    block(w, 'POST', MARK, reply['400'])
    await press('加入封鎖名單', dlg())
    const e = await said(/沒有送出/)
    expect(tight(e.textContent)).toBe(FIRST_REJECTED + reqId('REQ-VALIDATION_FAILED'))
    expect(e.classList.contains('error')).toBe(true)
  })

  it('不明之後關掉再打開：不會自己再送', async () => {
    const w = await markOnce('offline')
    await userEvent.click(button('取消', dlg()))
    await noDialog()
    expect(marks(w)).toHaveLength(1)
  })
})
