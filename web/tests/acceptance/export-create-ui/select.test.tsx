// @vitest-environment jsdom
/** 勾選（定案 1.1）、能不能按與說什麼（1.2 十二列與兩塊組合 10 例）、同意那一句（1.4）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  act, AUD, CREATE, EVENTDEFS, EXPORTS, FIELDS, LIST, PREVIEW, RULES, SEG, SETTINGS, VIEW, WANG, advance, atLogin, box, boxes, check,
  clickDialog, clickEl, clickPage, cond, controls, countsFor, debounce, dialog, expectNoIds, exportButton, fail, field, findBox,
  forbiddenPage, h1, h1Text, hang, hold, json, loaded, mainEl, nameOf, norm, off, old, openCreate, pageControl, pageText, pick,
  preparing, problem, ready, resetAll, settle, tick, until, baseFields, type COpts, type CWorld, type Make,
} from './fixtures'

afterEach(resetAll)

const NEED = '至少勾一種聯絡方式，才算得出名單有幾人。'
const GO = '按下去會再請你確認一次。'
const rail = () => pageText()
const exportName = () => (exportButton() ? nameOf(exportButton()!) : '（沒有）')
const state = () => ({ name: exportName(), off: exportButton() ? off(exportButton()!) : null })
const timeout503 = () => problem(503, 'AUDIENCE_QUERY_TIMEOUT')
const byScope = (make: Make, profile: boolean): Make => (c) =>
  c.search.includes('scope=PROFILE') === profile ? make(c) : json({ items: [] })

async function opened(opts: COpts = {}) {
  const w = openCreate(opts)
  await loaded()
  await debounce()
  return w
}
/** 只等抬頭（欄位或名稱讀不到時用） */
async function headed(opts: COpts) {
  const w = openCreate(opts)
  await until('抬頭與聯絡方式', () => h1Text().startsWith('匯出「') && findBox('Email'))
  await settle()
  await debounce()
  return w
}

describe('剛打開', () => {
  it('標題拿焦點、白話句與版本、什麼都不勾、用 identifiers: [] 查一次、不寫 0 人', async () => {
    const w = await opened()
    expect(h1Text()).toBe(`匯出「${SEG}」的名單`)
    expect(document.activeElement).toBe(h1())
    expect(rail()).toContain(cond(3))
    expect(rail()).toMatch(/第 3 版，陳柏翰.*修改/)
    expect(boxes().filter((b) => b.checked)).toHaveLength(0)
    expect(w.previews().length).toBeGreaterThan(0)
    for (const p of w.previews()) expect(p.identifiers).toEqual([])
    expect(rail()).toContain('受眾裡的人')
    expect(rail()).toContain('1,248')
    expect(rail()).toContain('−37')
    expect(rail()).not.toMatch(/(?<![\d,])0 ?人(?!有)/)
    expect(state()).toEqual({ name: '匯出…', off: true })
    expect(rail()).toContain(NEED)
    expect(exportButton()!.hasAttribute('disabled'), '要可以聚焦：用 aria-disabled').toBe(false)
    expectNoIds()
  })

  it('聯絡方式：幾人有、幾人兩個以上、沒有人有；每一種都標個資', async () => {
    await opened()
    const row = (n: string) => norm(box(n).labels?.[0] ?? box(n).closest('label'))
    expect(row('Email')).toContain('1,102 人有')
    expect(row('Email')).toContain('14 人有兩個以上')
    expect(row('裝置 ID')).toContain('沒有人有')
    for (const n of ['Email', '手機', '會員編號', 'LINE 使用者 ID', '裝置 ID']) expect(row(n), n).toContain('個資')
  })

  it('欄位依敏感等級分組：個資標示；高度敏感不能勾並寫怎麼解；停用的不列', async () => {
    await opened()
    const text = rail()
    expect(text).toContain('高度敏感，不能匯出')
    expect(text).toMatch(/欄位管理.*敏感等級調低/)
    for (const n of ['身分證字號', '健康狀況備註']) {
      expect(text).toContain(n)
      expect(findBox(n), `${n} 不能有勾選框`).toBeUndefined()
    }
    expect(text).not.toContain('停用的代碼')
    const order = ['一般與內部', '會員等級', '姓名', '高度敏感', '身分證字號']
    const at = order.map((s) => text.indexOf(s))
    expect(at, order.join('→')).toEqual([...at].sort((a, b) => a - b))
    expect(at[0]).toBeGreaterThanOrEqual(0)
    for (const n of ['會員等級', '姓名', '生日']) expect(box(n).checked).toBe(false)
  })

  it('沒勾就按匯出：聯絡方式那一組標錯、焦點到第一個勾選框；勾了就收掉', async () => {
    await opened()
    await clickEl(exportButton()!)
    await settle()
    expect(dialog()).toBeNull()
    expect(rail()).toContain('至少勾一種，對方才知道要聯絡誰。')
    expect(document.activeElement).toBe(boxes()[0])
    await check('Email')
    expect(rail()).not.toContain('至少勾一種，對方才知道要聯絡誰。')
  })
})

describe('勾選之後', () => {
  it('立刻不能按；停手 300ms 才重算、只算一次；算好寫人數', async () => {
    const w = await opened()
    const before = w.previews().length
    await check('Email')
    expect(state().off).toBe(true)
    expect(rail()).toContain('算好就可以按。')
    await clickEl(exportButton()!)
    expect(dialog()).toBeNull()
    await tick(200)
    await check('手機')
    await tick(250)
    expect(w.previews().length, '還沒停手 300ms').toBe(before)
    await debounce()
    expect(w.previews().length).toBe(before + 1)
    expect(w.previews().at(-1)!.identifiers).toEqual(['EMAIL', 'PHONE'])
    expect(state()).toEqual({ name: '匯出 1,190 人…', off: false })
    expect(rail()).toContain(GO)
    expect(rail()).toContain('Email、手機都沒有的，不放')
    expect(rail()).toContain('−21')
  })

  it('重算中：舊數字留著並寫「重新計算中」', async () => {
    const w = await ready()
    w.on('POST', PREVIEW, () => hang())
    await check('手機')
    await debounce()
    expect(rail()).toContain('重新計算中')
    expect(rail()).toContain('1,190')
    expect(state().off).toBe(true)
  })

  it('勾欄位不重算；欄名與送出的 attributes 依畫面順序；點名個資欄位', async () => {
    const w = await ready({}, ['手機', 'Email'])
    const n = w.previews().length
    await check('姓名', '會員等級')
    await debounce()
    expect(w.previews().length).toBe(n)
    const cols = rail().slice(rail().indexOf('檔案會有這幾欄'))
    const at = ['Email', '手機', '會員等級', '姓名'].map((c) => cols.indexOf(c))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(rail()).toMatch(/個資欄位：姓名/)
    w.on('POST', EXPORTS, () => hang())
    await clickPage(/^匯出 1,190 人…$/)
    await clickDialog('開始製作')
    const body = w.posts()[0]
    expect(body.identifiers.slice().sort()).toEqual(['EMAIL', 'PHONE'])
    expect(body.attributes).toEqual([baseFields()[0].field_id, baseFields()[3].field_id])
    expect(body.segment_version).toBe(3)
    expect(body.segment_id).toBeTruthy()
  })

  it('勾滿 50 個：其他停用；取消一個就可以再勾', async () => {
    const many = Array.from({ length: 52 }, (_, i) => field(100 + i, `f${i}`, `欄位${String(i).padStart(2, '0')}`))
    await headed({ fields: many.concat(baseFields()) })
    await until('欄位', () => findBox('欄位00'))
    for (let i = 0; i < 50; i++) await clickEl(box(`欄位${String(i).padStart(2, '0')}`))
    expect(rail()).toMatch(/已勾 ?50 ?個，到上限了/)
    expect(off(box('欄位50'))).toBe(true)
    // 用原生 click()：停用（disabled 或 aria-disabled）的勾選框不可以被勾上
    await act(async () => { box('欄位50').click() })
    expect(box('欄位50').checked).toBe(false)
    expect(off(box('欄位00'))).toBe(false)
    expect(off(box('Email')), '聯絡方式不受 50 個限制').toBe(false)
    await clickEl(box('欄位00'))
    expect(off(box('欄位50'))).toBe(false)
  })
})

describe('1.2 由上往下第一個符合', () => {
  it('第 4 列：人數 403 → 不能按、角色句、沒有「再算一次」、留在原頁', async () => {
    await opened({ before: (w) => w.on('POST', PREVIEW, fail['403']) })
    expect(forbiddenPage()).toBe(false)
    expect(state()).toEqual({ name: '匯出…', off: true })
    expect(rail()).toMatch(/角色已經不能匯出名單/)
    expect(pageControl('再算一次')).toBeUndefined()
  })

  it.each([['沒勾', []], ['有勾', ['Email']]] as const)('第 6 列：人數還在算、%s', async (_, names) => {
    openCreate({ before: (w) => w.on('POST', PREVIEW, () => hang()) })
    await loaded()
    await check(...names)
    await debounce()
    expect(state()).toEqual({ name: '匯出…', off: true })
    expect(rail()).toContain(names.length ? '算好就可以按。' : NEED)
    expect(rail()).toContain('計算中')
  })

  it('第 7 列：算太久、有勾 → 「不等人數，直接做…」可以按', async () => {
    await opened({ before: (w) => w.on('POST', PREVIEW, timeout503) })
    await pick('Email')
    const go = pageControl('不等人數，直接做…')
    expect(go).toBeTruthy()
    expect(off(go!)).toBe(false)
    expect(rail()).toContain('這次算太久，沒有算出來')
    expect(pageControl('再算一次')).toBeTruthy()
    for (const n of ['Email', '手機']) expect(norm(box(n).labels?.[0])).toContain('沒有算出來')
  })

  it('第 7 列：算太久、沒勾 → 不能按', async () => {
    await opened({ before: (w) => w.on('POST', PREVIEW, timeout503) })
    const go = pageControl('不等人數，直接做…')!
    expect(off(go)).toBe(true)
    expect(rail()).toContain('至少勾一種聯絡方式才能做。')
    await clickEl(go)
    expect(dialog()).toBeNull()
  })

  it.each([
    ['500', fail['500']],
    ['斷線', fail.offline],
    ['別的 503', () => problem(503, 'SERVICE_UNAVAILABLE')],
    ['409', () => problem(409, 'SOMETHING')],
    ['沒有回應（前端逾時）', () => hang()],
  ] as const)('第 8 列：人數 %s → 只能再算一次，不給「不等人數」', async (_, make) => {
    const w = await opened({ before: (world) => world.on('POST', PREVIEW, make) })
    await pick('Email')
    await advance(90_000)
    expect(rail()).toContain('暫時算不出人數')
    expect(rail()).toContain('算出人數才能匯出。')
    expect(state()).toEqual({ name: '匯出…', off: true })
    expect(pageControl('不等人數，直接做…')).toBeUndefined()
    w.off('POST', PREVIEW)
    await clickPage('再算一次')
    await debounce()
    expect(state()).toEqual({ name: '匯出 1,102 人…', off: false })
    expect(document.activeElement, '按鈕不見了要到固定標題').toBe(h1())
  })

  it('第 9 列：受眾沒有人（沒勾也一樣）→「回受眾看條件」，沒有匯出鈕', async () => {
    await opened({
      before: (w) => { w.counts = () => ({ ...countsFor([]), members: 0, suppressed: 0, no_identifier: 0 }) },
    })
    expect(exportButton()).toBeUndefined()
    expect(rail()).toContain('這個受眾現在沒有人。')
    expect(rail()).not.toContain(NEED)
    expect(pageControl('回受眾看條件')!.getAttribute('href')).toBe(VIEW)
  })

  it('第 11 列：放得進 0 人 →「匯出 0 人…」不能按', async () => {
    await opened()
    await pick('裝置 ID')
    expect(state()).toEqual({ name: '匯出 0 人…', off: true })
    expect(rail()).toContain('名單會是空的。')
    await clickEl(exportButton()!)
    expect(dialog()).toBeNull()
  })

  it('底部：有人數寫人數與「看少了誰」（焦點到那張卡的標題）；計算中寫「計算中」', async () => {
    await ready()
    const dock = mainEl().querySelector<HTMLElement>('.au-dock')!
    expect(dock, '固定在底部的人數').toBeTruthy()
    expect(norm(dock)).toContain('1,190')
    const see = controls(dock).find((c) => nameOf(c) === '看少了誰')!
    see.focus()
    await clickEl(see)
    await settle()
    expect(document.activeElement?.tagName).toBe('H2')
    expect(window.location.pathname).toBe(CREATE)
  })

  it.each([
    ['算太久', timeout503, '沒有算出來'],
    ['500', fail['500'], '沒有算出來'],
    ['計算中', () => hang(), '計算中'],
  ] as const)('底部人數 %s：寫「%s」', async (_, make, want) => {
    await opened({ before: (w) => w.on('POST', PREVIEW, make) })
    expect(norm(mainEl().querySelector('.au-dock'))).toContain(want)
  })
})

describe('兩塊不同狀態的 10 個例子', () => {
  it('1 欄位 5xx＋人數成功、有勾 → 可以只匯出聯絡方式', async () => {
    await headed({ before: (w) => w.on('GET', FIELDS, byScope(fail['500'], true)) })
    await pick('Email')
    expect(rail()).toContain('暫時讀不到欄位')
    expect(rail()).toContain('不附資料也可以先匯出聯絡方式。')
    expect(state()).toEqual({ name: '匯出 1,102 人…', off: false })
  })

  it('2 名稱 5xx＋人數成功、有勾 → 可以匯出；版本照寫、有「看受眾」', async () => {
    const w = await headed({ before: (world) => world.on('GET', EVENTDEFS, fail['500']) })
    await pick('Email')
    expect(rail()).toMatch(/寫不出.{0,8}條件/)
    expect(rail()).toMatch(/第 3 版/)
    expect(pageControl('看受眾')!.getAttribute('href')).toBe(VIEW)
    expect(state().off).toBe(false)
    w.off('GET', EVENTDEFS)
    await clickPage('重試')
    await until('白話句', () => rail().includes(cond(3)))
    expect(document.activeElement).toBe(h1())
  })

  it('3 GET /fields 全部失敗 → 兩塊各自說明，照樣可以匯出', async () => {
    await headed({ before: (w) => w.on('GET', FIELDS, fail['500']) })
    await pick('Email')
    expect(rail()).toMatch(/寫不出.{0,8}條件/)
    expect(rail()).toContain('暫時讀不到欄位')
    expect(state().off).toBe(false)
  })

  it('4 受眾還在讀＋人數 404 → 整頁已刪除', async () => {
    openCreate({
      before: (w) => {
        w.on('GET', AUD, () => hang())
        w.on('POST', PREVIEW, () => problem(404, 'AUDIENCE_NOT_FOUND'))
      },
    })
    await until('整頁已刪除', () => h1Text() === '這個受眾已經被刪除')
    expect(document.activeElement).toBe(h1())
    expect(pageControl('看匯出紀錄')!.getAttribute('href')).toBe(LIST)
    expect(rail()).not.toContain('先前送出的那一次')
  })

  it('5 受眾 5xx＋人數成功 → 整頁失敗；重試後焦點到固定標題', async () => {
    const w = openCreate({ before: (world) => world.on('GET', AUD, fail['500']) })
    await until('整頁失敗', () => /讀不到這個受眾/.test(rail()))
    await debounce()
    expect(boxes()).toHaveLength(0)
    expect(exportButton()).toBeUndefined()
    w.off('GET', AUD)
    await clickPage('重試')
    await loaded()
    expect(document.activeElement).toBe(h1())
  })

  it('6 受眾重讀失敗＋人數算太久 → 第 5 列：不給「不等人數」', async () => {
    const w = await ready()
    w.on('GET', AUD, fail['500'])
    w.bump()
    await check('手機')
    await debounce()
    await until('重讀失敗', () => /讀不到新的條件/.test(rail()))
    w.on('POST', PREVIEW, timeout503)
    await check('手機')
    await debounce()
    const go = pageControl('不等人數，直接做…')
    expect(!go || off(go), '受眾重讀失敗時不可以「不等人數」').toBe(true)
    expect(rail()).toMatch(/讀到新的條件.{0,4}匯出/)
  })

  it.each([['次數先回', true], ['人數先回', false]] as const)('7 次數 403＋人數 403（%s）→ 第 4 列，不換整頁', async (_, countFirst) => {
    let a!: ReturnType<typeof hold>
    let b!: ReturnType<typeof hold>
    const w = openCreate({
      before: (world) => {
        a = hold(world, 'GET', EXPORTS)
        b = hold(world, 'POST', PREVIEW)
      },
    })
    await loaded()
    await debounce()
    const [first, second] = countFirst ? [a, b] : [b, a]
    await first.release(fail['403'])
    await second.release(fail['403'])
    w.off('POST', PREVIEW)
    expect(forbiddenPage()).toBe(false)
    expect(rail()).toMatch(/角色已經不能匯出名單/)
    expect(state().off).toBe(true)
  })

  it('8 退訂失敗＋人數成功、全部不知道 → 可以匯出，寫兩種可能', async () => {
    await opened({ before: (w) => { w.on('GET', RULES, fail['500']); w.counts = (ids) => ({ ...countsFor(ids), consent_unknown: countsFor(ids).exported }) } })
    await pick('Email')
    expect(state().off).toBe(false)
    expect(rail()).toContain('可能沒有指定退訂欄位，或這些人都還沒有填')
  })

  it('9 人數 5xx＋沒勾 → 第 8 列', async () => {
    await opened({ before: (w) => w.on('POST', PREVIEW, fail['500']) })
    expect(rail()).toContain('算出人數才能匯出。')
    expect(rail()).not.toContain(NEED)
  })

  it('10 人數算太久＋沒勾 → 第 7 列沒勾', async () => {
    await opened({ before: (w) => w.on('POST', PREVIEW, timeout503) })
    expect(rail()).toContain('至少勾一種聯絡方式才能做。')
    expect(rail()).not.toContain('算出人數才能匯出。')
  })
})

describe('其他塊', () => {
  it('一個欄位都沒啟用：說明並連到欄位管理', async () => {
    await headed({ fields: [] })
    await until('說明', () => rail().includes('還沒有啟用任何客戶欄位'))
    expect(pageControl('欄位管理')!.getAttribute('href')).toBe('/fields')
    await pick('Email')
    expect(state().off).toBe(false)
  })

  it('全部是高度敏感：只列鎖頭那一組', async () => {
    await headed({ fields: [field(1, 'id_no', '身分證字號', 'RESTRICTED')] })
    await until('鎖頭組', () => rail().includes('高度敏感，不能匯出'))
    expect(rail()).not.toContain('一般與內部')
    expect(boxes()).toHaveLength(5)
  })

  it('欄位讀取中：聯絡方式可以先勾', async () => {
    await headed({ before: (w) => w.on('GET', FIELDS, byScope(() => hang(), true)) })
    await pick('Email')
    expect(state().off).toBe(false)
  })

  it('欄位讀不到：重試後讀到，焦點到固定標題', async () => {
    const w = await headed({ before: (world) => world.on('GET', FIELDS, byScope(fail.offline, true)) })
    w.off('GET', FIELDS)
    await clickPage('重試')
    await until('欄位', () => findBox('會員等級'))
    expect(document.activeElement).toBe(h1())
  })

  it('名稱讀取中擋匯出', async () => {
    await headed({ before: (w) => w.on('GET', EVENTDEFS, () => hang()) })
    await pick('Email')
    expect(state()).toEqual({ name: '匯出…', off: true })
    expect(rail()).toContain('算好就可以按。')
  })

  it('只有時區失敗：不算失敗', async () => {
    await opened({ before: (w) => w.on('GET', SETTINGS, fail['500']) })
    await pick('Email')
    expect(rail()).not.toMatch(/寫不出/)
    expect(rail()).toContain(cond(3))
    expect(state().off).toBe(false)
  })

  it('時區 403 不換整頁', async () => {
    await opened({ before: (w) => w.on('GET', SETTINGS, fail['403']) })
    expect(forbiddenPage()).toBe(false)
  })

  const many = (n: number) => Array.from({ length: n }, (_, i) => old(i))
  it.each([
    ['兩次（製作中與沒做成的都算）', [preparing({ export_id: old(1).export_id, created_by: WANG }), old(2, { status: 'FAILED', failure: 'QUERY_TIMEOUT', counts: null })], /匯出過 2 次/],
    ['剛好 100', many(100), /匯出過 100 次(?!以上)/],
    ['超過 100', many(101), /匯出過 100 次以上/],
  ])('匯出過幾次：%s', async (_, exports, want) => {
    const w = await opened({ exports })
    expect(rail()).toMatch(want)
    expect(pageControl('看紀錄')!.getAttribute('href')).toBe(LIST)
    for (const c of w.calls('GET', EXPORTS)) expect(new URLSearchParams(c.search).get('limit')).toBe('100')
  })

  it.each([
    ['0 次', () => {}],
    ['失敗', (w: CWorld) => w.on('GET', EXPORTS, fail['500'])],
    ['讀取中', (w: CWorld) => w.on('GET', EXPORTS, () => hang())],
  ] as const)('匯出過幾次 %s：不寫', async (_, before) => {
    await opened({ before })
    expect(rail()).not.toMatch(/匯出過|次以上/)
  })
})

describe('1.4 不知道有沒有同意', () => {
  const ALL = '全部都不知道有沒有同意收行銷訊息'
  const rule = { rule_id: '01JG0RULE000000000000000001', field_id: 'f', key: 'k', display_name: '退訂', values: null, status: 'ACTIVE', active_count: 0, created_by: null, created_at: '2026-12-01T00:00:00Z', removed_by: null, removed_at: null }
  const unknown = (n: 'all' | number) => (w: CWorld) => {
    w.counts = (ids) => ({ ...countsFor(ids), consent_unknown: n === 'all' ? countsFor(ids).exported : n })
  }
  const run = async (opts: COpts) => {
    await opened(opts)
    await pick('Email', '手機')
    return rail()
  }
  it('0 人：不寫', async () => expect(await run({ before: unknown(0) })).not.toContain('不知道'))
  it('不是全部：寫其中幾人', async () =>
    expect(await run({ before: unknown(412) })).toMatch(/其中 412 人不知道有沒有同意收行銷訊息，照樣放進去/))
  it('全部、一個退訂欄位都沒有：寫原因並「去指定」', async () => {
    const t = await run({ before: unknown('all') })
    expect(t).toContain(ALL)
    expect(t).toContain('因為還沒有指定退訂欄位')
    expect(pageControl('去指定')!.getAttribute('href')).toBe('/fields?tab=opt-out')
  })
  it.each([
    ['有退訂欄位', { rules: [rule], before: unknown('all') } as COpts],
    ['退訂讀取中', { before: (w: CWorld) => { unknown('all')(w); w.on('GET', RULES, () => hang()) } } as COpts],
  ])('全部、%s：只寫全部都不知道，不寫原因', async (_, opts) => {
    const t = await run(opts)
    expect(t).toContain(ALL)
    expect(t).not.toMatch(/沒有指定退訂欄位|還沒有填/)
    expect(pageControl('去指定')).toBeUndefined()
  })
})

describe('沒有未確認時的 401、403（定案第 5 節的表）', () => {
  const blocks: [string, string, string, boolean, ((make: Make) => Make)?][] = [
    ['受眾', 'GET', AUD, true],
    ['名稱（事件）', 'GET', EVENTDEFS, true],
    ['欄位', 'GET', FIELDS, true, (m) => byScope(m, true)],
    ['退訂', 'GET', RULES, false],
    ['次數', 'GET', EXPORTS, false],
    ['人數', 'POST', PREVIEW, false],
  ]
  it.each(blocks)('%s 401 → 登入頁', async (_, method, path, __, wrap) => {
    openCreate({ before: (w) => w.on(method, path, wrap ? wrap(fail['401']) : fail['401']) })
    await until('登入頁', atLogin)
  })
  it.each(blocks)('%s 403', async (_, method, path, whole, wrap) => {
    openCreate({ before: (w) => w.on(method, path, wrap ? wrap(fail['403']) : fail['403']) })
    if (whole) await until('整頁無權限', forbiddenPage)
    else {
      await loaded()
      await debounce()
      expect(forbiddenPage()).toBe(false)
    }
  })

  it.each([
    ['受眾', 'GET', AUD, /讀不到這個受眾/],
    ['欄位', 'GET', FIELDS, /暫時讀不到欄位/],
    ['名稱', 'GET', EVENTDEFS, /寫不出.{0,8}條件/],
  ] as const)('%s 沒有回應：有時間上限', async (_, method, path, want) => {
    openCreate({ before: (w) => w.on(method, path, () => hang()) })
    await advance(70_000)
    expect(rail()).toMatch(want)
  })
})
