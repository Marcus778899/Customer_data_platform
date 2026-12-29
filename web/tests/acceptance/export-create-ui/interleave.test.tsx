// @vitest-environment jsdom
/** 交錯（定案第 3 節 X1～X20）與組合表列 1～20（export-ui-cases.md 第 4 節，以定案為準）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, ME, ME_REF, PICK, PREVIEW, RULES, WANG, advance, atLogin, box, check, clickDialog, clickEl, clickPage,
  countsFor, debounce, dialog, dialogControl, exportButton, fail, fireEvent, forbiddenPage, hold, nameOf, old, once,
  openCreate, openDialog, pageControl, pageText, pick, problem, ready, resetAll, settle, startSend, findBox, enabledExport, until, act, loaded, off,
  LIST, type Body, type CWorld,
} from './fixtures'

afterEach(resetAll)

const at = () => window.location.pathname
const atExport = (id: string) => until(`到 ${id}`, () => at() === `/exports/${id}`)
const lists = (w: CWorld) => w.calls('GET', EXPORTS)
const note = () => /先前送出/.test(pageText())
const BODY = (over: Partial<Body> = {}): Body => ({
  segment_id: '01JF0SEGMENT000000000000A1', segment_version: 3, identifiers: ['EMAIL', 'PHONE'], attributes: ['01JG0F1E1D0000000000000004'], ...over,
})
const theirs = (w: CWorld, over: Partial<Body> = {}) => w.make(BODY(over), { created_by: WANG })

/** 送出斷線：伺服器沒有做出來（除非之後用 w.make 補上） */
async function unsure(w: CWorld) {
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await settle()
  expect(dialog()!.textContent).toContain('不確定有沒有開始製作')
  return w.posts()[w.posts().length - 1]
}
async function look() {
  await clickDialog('查結果')
  await settle()
}
const notSeen = () => expect(dialog()!.textContent).toContain('還沒看到')
/** 連按兩下：同一個工作週期內按兩次 */
async function twice(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el)
    fireEvent.click(el)
  })
  await settle()
}

describe('X1～X4 人數與對話框', () => {
  it('X1 勾完立刻按：沒有對話框', async () => {
    await ready()
    await check('會員編號')
    await clickEl(exportButton()!)
    expect(dialog()).toBeNull()
  })

  it.each([['成功', undefined], ['失敗', fail['500']], ['算太久', () => problem(503, 'AUDIENCE_QUERY_TIMEOUT')]] as const)(
    'X2 先送的後回來（%s）：丟掉', async (_, other) => {
      const w = openCreate()
      await loaded()
      await debounce()
      const first = hold(w, 'POST', PREVIEW)
      await pick('Email')
      first.stop()
      await check('手機')
      await debounce()
      await until('可以按', () => nameOf(exportButton()!) === '匯出 1,190 人…')
      await first.release(other)
      expect(nameOf(exportButton()!)).toBe('匯出 1,190 人…')
      expect(off(exportButton()!)).toBe(false)
      expect(pageText()).not.toContain('暫時算不出人數')
      expect(pageControl('不等人數，直接做…')).toBeUndefined()
    })

  it('X2 先送的先回來但勾選已經換了：丟掉，等新的', async () => {
    const w = openCreate()
    await loaded()
    await debounce()
    const first = hold(w, 'POST', PREVIEW)
    await pick('Email')
    first.stop()
    await check('手機')
    const second = hold(w, 'POST', PREVIEW)
    await debounce()
    await first.release()
    expect(off(exportButton()!), '舊勾選的人數不可以放開按鈕').toBe(true)
    await second.release()
    await until('可以按', () => nameOf(exportButton()!) === '匯出 1,190 人…' && !off(exportButton()!))
  })

  it('X2 改回原本的勾選：數字對', async () => {
    await ready({}, ['Email'])
    await check('手機')
    await check('手機')
    await debounce()
    await until('可以按', () => nameOf(exportButton()!) === '匯出 1,102 人…' && !off(exportButton()!))
  })

  it('X3 對話框開著時退訂、次數、欄位回來：對話框內容不變', async () => {
    let rules!: ReturnType<typeof hold>
    let counts!: ReturnType<typeof hold>
    const w = openCreate({
      before: (world) => {
        world.counts = (ids) => ({ ...countsFor(ids), consent_unknown: countsFor(ids).exported })
        rules = hold(world, 'GET', RULES)
        counts = hold(world, 'GET', EXPORTS)
      },
    })
    await loaded()
    await pick(...PICK)
    await until('可以按', () => !off(exportButton()!))
    await openDialog()
    counts.stop()
    const before = dialog()!.textContent
    w.exports = [old(1)]
    await rules.release()
    await counts.release()
    expect(dialog()!.textContent).toBe(before)
    expect(pageText()).toContain('因為還沒有指定退訂欄位')
    expect(pageText()).toContain('匯出過 1 次')
  })

  it('X4 對話框開著放很久：不自動重算、不重讀受眾', async () => {
    const w = await ready()
    await openDialog()
    const [p, a] = [w.previews().length, w.count('GET', AUD)]
    await advance(600_000)
    expect(w.previews().length).toBe(p)
    expect(w.count('GET', AUD)).toBe(a)
    expect(dialog()!.textContent).toContain('1,190')
  })
})

describe('X8～X10 別塊的回應', () => {
  it('X8 查結果途中，頁面那顆鎖住、只送一次', async () => {
    const w = await ready()
    await unsure(w)
    const h = hold(w, 'GET', EXPORTS)
    const n = lists(w).length
    await clickDialog('查結果')
    const behind = pageControl('查結果')
    expect(behind, '對話框開著時背後頁面也要有「查結果」').toBeTruthy()
    await clickEl(behind!)
    expect(lists(w).length).toBe(n + 1)
    await h.release()
  })

  it('X7 頁面上按查結果：途中按鈕鎖住，回來才放開', async () => {
    const w = await ready()
    await unsure(w)
    await clickDialog('取消')
    const h = hold(w, 'GET', EXPORTS)
    const n = lists(w).length
    await clickPage('查結果')
    const busy = pageControl(/查結果|查詢中|查/)!
    expect(off(busy)).toBe(true)
    await clickEl(busy)
    expect(lists(w).length).toBe(n + 1)
    await h.release()
    expect(dialog()).toBeNull()
  })

  it.each([['401', fail['401']], ['403', fail['403']]] as const)('X9 送出中，退訂／欄位的 %s 回來：留在原頁，等建立的結果', async (_, make) => {
    let rules!: ReturnType<typeof hold>
    let fields!: ReturnType<typeof hold>
    const w = openCreate({
      before: (world) => {
        rules = hold(world, 'GET', RULES)
        fields = hold(world, 'GET', FIELDS, (c) => c.search.includes('scope=PROFILE'))
      },
    })
    await until('聯絡方式', () => findBox('Email'))
    await pick('Email')
    await until('可以按', enabledExport)
    await openDialog()
    const post = hold(w, 'POST', EXPORTS)
    await clickDialog('開始製作')
    await rules.release(make)
    await fields.release(make)
    expect(atLogin()).toBe(false)
    expect(forbiddenPage()).toBe(false)
    expect(dialog()).not.toBeNull()
    await post.release()
    await atExport(w.exports[0].export_id)
  })

  it('X10 讀已有的途中，別塊的 401 回來：到登入頁，不可以送', async () => {
    let rules!: ReturnType<typeof hold>
    const w = openCreate({ before: (world) => { rules = hold(world, 'GET', RULES) } })
    await loaded()
    await pick(...PICK)
    await openDialog()
    const pre = hold(w, 'GET', EXPORTS)
    await clickDialog('開始製作')
    await rules.release(fail['401'])
    await until('登入頁', atLogin)
    await pre.release()
    await advance(2000)
    expect(w.posts()).toHaveLength(0)
    expect(atLogin()).toBe(true)
  })
})

describe('X11～X16 另一個分頁、晚到的第一次', () => {
  it('X11 另一個分頁做了內容不同的：不算；再送遇到「已有一份在製作」，帶去看的就是它', async () => {
    const w = await ready()
    await unsure(w)
    const other = w.make(BODY({ identifiers: ['EMAIL'] }))
    await look()
    notSeen()
    await clickDialog('再送一次')
    await settle()
    expect(dialog()!.textContent).toContain('這次沒有開始製作')
    await clickDialog('看正在製作的那一份')
    await atExport(other.export_id)
  })

  it('X12 內容相同、在「讀已有的」之後才做：算同一份', async () => {
    const w = await ready()
    await unsure(w)
    const same = w.make(BODY())
    await look()
    await atExport(same.export_id)
    expect(note()).toBe(false)
  })

  it('X13 內容相同、「讀已有的」之前就有：不算', async () => {
    const w = await ready()
    w.make(BODY(), { status: 'READY' })
    await unsure(w)
    await look()
    notSeen()
  })

  it('X14 別人做了內容相同的：不算', async () => {
    const w = await ready()
    await unsure(w)
    theirs(w)
    await look()
    notSeen()
  })

  it.each([
    ['受眾版本不同', { segment_version: 2 }],
    ['少一個識別碼', { identifiers: ['EMAIL'] }],
    ['多一個屬性', { attributes: ['01JG0F1E1D0000000000000004', '01JG0F1E1D0000000000000001'] }],
    ['沒有屬性', { attributes: [] }],
  ])('%s 不算同一份', async (_, over) => {
    const w = await ready()
    await unsure(w)
    w.make(BODY(over), { status: 'READY' })
    await look()
    notSeen()
  })

  it('別的受眾同內容的不算（查詢帶 segment_id）', async () => {
    const w = await ready()
    await unsure(w)
    w.make(BODY({ segment_id: '01JF0SEGMENT000000000000A2' }))
    await look()
    notSeen()
  })

  it.each(['FAILED', 'READY'] as const)('比對不看狀態（%s）、不看欄名與順序', async (status) => {
    const w = await ready()
    await unsure(w)
    const made = w.make(BODY(), { status })
    w.patch({ columns: [...made.columns].reverse().map((c) => ({ ...c, header: `${c.header}（改名）` })) }, made.export_id)
    await look()
    await atExport(made.export_id)
  })

  it('X15 晚到的第一次在再送之前做成：再送前的查找到，不送', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    notSeen()
    const late = w.make(BODY())
    await clickDialog('再送一次')
    await atExport(late.export_id)
    expect(w.posts()).toHaveLength(1)
  })

  it('X16 晚到的第一次在查完到送出之間做成（還在製作）→ 已有一份在製作', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    once(w, 'POST', EXPORTS, () => {
      w.make(BODY())
      return problem(409, 'EXPORT_IN_PROGRESS')
    })
    await clickDialog('再送一次')
    await settle()
    expect(dialog()!.textContent).toMatch(/可能.{0,4}先前送出/)
    await clickDialog('看正在製作的那一份')
    await atExport(w.exports[0].export_id)
  })
})

describe('X17～X18 改過選項、換過版本', () => {
  async function changeAndResend() {
    await clickDialog('取消')
    await check('會員等級')
    await debounce()
    await clickPage('再送一次')
    expect(dialog()!.textContent).toContain('會員等級')
  }

  it('X17 查到先前的 A：到 A，帶「先前那一份」', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    await changeAndResend()
    const a = w.make(BODY(), { status: 'READY' })
    await clickDialog('再送一次')
    await atExport(a.export_id)
    await until('說明', note)
    expect(pageText()).toMatch(/再匯出一次/)
    expect(w.posts()).toHaveLength(1)
  })

  it.each([['A', 0], ['B', 1], ['兩份（取最新）', 2]] as const)('X17 送 B 也不明，之後查到 %s', async (_, which) => {
    const w = await ready()
    await unsure(w)
    await look()
    await changeAndResend()
    once(w, 'POST', EXPORTS, fail.offline)
    await clickDialog('再送一次')
    await settle()
    const b = w.posts()[1]
    expect(b.attributes).toEqual(['01JG0F1E1D0000000000000001', '01JG0F1E1D0000000000000004'])
    const made = which === 0 ? [w.make(BODY())] : which === 1 ? [w.make(b)] : [w.make(BODY()), w.make(b)]
    await look()
    await atExport(made.at(-1)!.export_id)
    expect(note()).toBe(which === 0)
  })

  it('X18 送 A 不明 → 再送被 409 擋 → 換版 → 再送：A 用送出時的版本比', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    w.bump()
    await clickDialog('再送一次')
    await debounce()
    expect(dialog()).toBeNull()
    await until('再送一次可按', () => pageControl('再送一次') && !off(pageControl('再送一次')!))
    const a = w.make(BODY({ segment_version: 3 }), { status: 'READY' })
    await clickPage('再送一次')
    await clickDialog('再送一次')
    await atExport(a.export_id)
    expect(w.posts()).toHaveLength(2)
  })

  it('改了選項後，查先前送過的每一份；沒有才照現在的勾選送', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    await changeAndResend()
    await clickDialog('再送一次')
    await atExport(w.exports[0].export_id)
    expect(w.posts()).toHaveLength(2)
    expect(w.posts()[1].attributes).toHaveLength(2)
  })
})

describe('X19 連按兩下只送一次', () => {
  it('開始製作', async () => {
    const w = await ready()
    await openDialog()
    const n = lists(w).length
    await twice(dialogControl('開始製作')!)
    expect(w.posts()).toHaveLength(1)
    expect(lists(w).length, '讀已有的只讀一次').toBeLessThanOrEqual(n + 1)
  })
  it('查結果', async () => {
    const w = await ready()
    await unsure(w)
    const n = lists(w).length
    await twice(dialogControl('查結果')!)
    expect(lists(w).length).toBe(n + 1)
  })
  it('再送一次', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    const n = lists(w).length
    await twice(dialogControl('再送一次')!)
    expect(w.posts()).toHaveLength(2)
    expect(lists(w).length).toBe(n + 1)
  })
  it('重新登入', async () => {
    const w = await ready()
    await unsure(w)
    once(w, 'GET', EXPORTS, fail['401'])
    await look()
    const n = w.count('GET', ME)
    const h = hold(w, 'GET', ME)
    await twice(dialogControl('重新登入')!)
    expect(w.count('GET', ME)).toBe(n + 1)
    await h.release()
  })
})

describe('X20 記下 100 筆之後，別人又匯出很多', () => {
  const HUNDRED = Array.from({ length: 130 }, (_, i) => old(i, { status: 'READY' }))
  it('一直翻到第一筆記下的為止：跨頁也找得到自己的', async () => {
    const w = await ready({ exports: HUNDRED })
    await unsure(w)
    const mine = w.make(BODY())
    for (let i = 0; i < 150; i++) theirs(w)
    const n = lists(w).length
    await look()
    await atExport(mine.export_id)
    expect(lists(w).length - n).toBeGreaterThanOrEqual(2)
  })

  it('讀到第一筆記下的就停：第 101 筆以後的舊匯出（同內容）不算', async () => {
    const same = Array.from({ length: 30 }, (_, i) => old(200 + i, { status: 'READY', segment_version: 3, columns: [] }))
    const w = await ready({ exports: Array.from({ length: 100 }, (_, i) => old(i, { status: 'READY', created_by: WANG })).concat(same) })
    // 第 101 筆以後放同內容的舊匯出
    for (const e of same) w.patch({ columns: colsOf(w), created_by: ME_REF }, e.export_id)
    await unsure(w)
    const n = lists(w).length
    await look()
    notSeen()
    expect(lists(w).length - n, '第一頁第一筆就是記下的').toBe(1)
    expect(at()).not.toMatch(/^\/exports/)
  })

  it('這個受眾一筆都沒有', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    notSeen()
  })
})

function colsOf(w: CWorld) {
  const made = w.make(BODY())
  w.exports = w.exports.filter((e) => e.export_id !== made.export_id)
  return made.columns
}

describe('組合表列 1～20', () => {
  it.each([['401', fail['401']], ['403', fail['403']], ['500', fail['500']], ['斷線', fail.offline]] as const)(
    '列 1 讀已有的 %s：不送、「沒有開始製作」、留在原頁，可以再按', async (_, make) => {
      const w = await ready()
      await openDialog()
      once(w, 'GET', EXPORTS, make)
      await clickDialog('開始製作')
      await settle()
      expect(w.posts()).toHaveLength(0)
      expect(dialog()!.textContent).toContain('沒有開始製作')
      expect(atLogin() || forbiddenPage()).toBe(false)
    })
  it('列 1 再試一次：重新讀已有的再送', async () => {
    const w = await ready()
    await openDialog()
    once(w, 'GET', EXPORTS, fail.offline)
    await clickDialog('開始製作')
    await clickDialog('再試一次')
    await atExport(w.exports[0].export_id)
    expect(w.posts()).toHaveLength(1)
  })
  it('列 2 送出成功：到那一份；送出中兩顆鎖住、寫「送出中」', async () => {
    const w = await ready()
    await openDialog()
    const h = hold(w, 'POST', EXPORTS)
    await clickDialog('開始製作')
    expect(off(dialogControl('取消')!)).toBe(true)
    expect(off(dialogControl(/送出中/)!)).toBe(true)
    await h.release()
    await atExport(w.exports[0].export_id)
    expect(dialog()).toBeNull()
    expect(note()).toBe(false)
  })
  it('列 3 AUDIENCE_CONFLICT：version.test.tsx；列 6 400：以下', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => {
      w.restrict('姓名')
      w.fields = w.fields.filter((f) => f.display_name !== '常去門市')
      return problem(400, 'VALIDATION_FAILED')
    })
    await check('常去門市', '會員等級')
    await startSend()
    await settle()
    expect(dialog()).toBeNull()
    expect(pageText()).toContain('「姓名」剛被改成高度敏感，不能匯出')
    expect(pageText()).toContain('「常去門市」剛被停用，不能再附上')
    expect(pageText()).toContain('已經幫你取消。其他勾選都還在。')
    expect(box('Email').checked && box('手機').checked && box('會員等級').checked).toBe(true)
    await debounce()
    await until('可以按', () => !off(exportButton()!))
    await startSend()
    await atExport(w.exports[0].export_id)
    expect(w.posts()[1].attributes).toEqual(['01JG0F1E1D0000000000000001'])
  })
  it('列 6 400 但每個欄位都還能匯出：「請重新整理」＋請求編號；422、CSRF_INVALID 同樣處理', async () => {
    for (const [status, code] of [[400, 'VALIDATION_FAILED'], [422, 'SOMETHING'], [403, 'CSRF_INVALID']] as const) {
      const w = await ready()
      w.on('POST', EXPORTS, () => problem(status, code))
      await startSend()
      await settle()
      expect(pageText(), code).toContain('請重新整理再試一次')
      expect(pageText()).toContain(`REQ-${code}`)
      expect(forbiddenPage()).toBe(false)
      resetAll()
    }
  })
  it('列 6 400 而且欄位讀不到：欄位那一塊可重試，讀到後取消並點名', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => {
      w.restrict('姓名')
      w.on('GET', FIELDS, fail['500'])
      return problem(400, 'VALIDATION_FAILED')
    })
    await startSend()
    await settle()
    expect(pageText()).toMatch(/不能匯出.*讀不到/)
    w.off('GET', FIELDS)
    await clickPage('重試')
    await until('點名', () => pageText().includes('「姓名」剛被改成高度敏感'))
    expect(box('Email').checked).toBe(true)
  })
  it('列 4 EXPORT_IN_PROGRESS：帶去看自己最新的那一份；沒有就到匯出紀錄', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, () => problem(409, 'EXPORT_IN_PROGRESS'))
    await startSend()
    theirs(w)
    await clickDialog('看正在製作的那一份')
    await until('紀錄', () => at() === '/exports')
    expect(window.location.search).toBe(LIST.slice(LIST.indexOf('?')))
  })
  it('列 5 AUDIENCE_NOT_FOUND：回受眾列表、看匯出紀錄', async () => {
    for (const [name, want] of [['回受眾列表', '/audience'], ['看匯出紀錄', '/exports']] as const) {
      const w = await ready()
      once(w, 'POST', EXPORTS, () => problem(404, 'AUDIENCE_NOT_FOUND'))
      await startSend()
      await clickDialog(name)
      await until(want, () => at() === want)
      resetAll()
    }
  })
  it('列 7 403：「沒有開始製作」＋該找誰', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail['403'])
    await startSend()
    expect(dialog()!.textContent).toContain('沒有開始製作，你的角色已經不能匯出名單。請管理員來做。')
  })
  it('列 8、9 不確定 → 查到同一份就過去（頁面上查）', async () => {
    const w = await ready()
    await unsure(w)
    await clickDialog('取消')
    const made = w.make(BODY(), { status: 'FAILED', failure: 'QUERY_TIMEOUT' })
    await clickPage('查結果')
    await atExport(made.export_id)
  })
  it('列 10、13、15 沒看到 → 再送（先查沒有）→ 成功', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    notSeen()
    const n = lists(w).length
    await clickDialog('再送一次')
    await atExport(w.exports[0].export_id)
    expect(lists(w).length).toBeGreaterThan(n)
    expect(w.posts()).toHaveLength(2)
    expect(note()).toBe(false)
  })
  it('列 11、12、14、16、17、18 見 matrix-unconfirmed.test.tsx；列 16 沿用第一次記下的', async () => {
    const w = await ready()
    await unsure(w)
    await look()
    // 第一次晚到：在「第二次送」之前就已經在了也要找得到（記下的沿用第一次的）
    once(w, 'POST', EXPORTS, () => {
      w.make(BODY())
      return fail.offline()
    })
    await clickDialog('再送一次')
    await settle()
    const first = w.exports[0]
    await look()
    await atExport(first.export_id)
  })
  it('列 19 查到兩份以上：到最新的', async () => {
    const w = await ready()
    await unsure(w)
    w.make(BODY(), { status: 'READY' })
    const newest = w.make(BODY())
    await look()
    await atExport(newest.export_id)
  })
  it('沒有未確認時，每次按都重讀已有的：先被擋、中間別的分頁做了同內容的、再送不明 → 不可當成這次的', async () => {
    const w = await ready()
    once(w, 'POST', EXPORTS, fail['403'])
    await startSend()
    await clickDialog('關閉')
    w.make(BODY(), { status: 'READY' })
    await unsure(w)
    await look()
    notSeen()
  })
})
