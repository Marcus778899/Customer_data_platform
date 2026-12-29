// @vitest-environment jsdom
/**
 * export-integration-ui（整合）：管理員從受眾頁一路做到「名單放到出件區、收回、查得到紀錄」。
 * 只驗跨頁的銜接；各頁自己的狀態與「結果不明」的組合由 export-records-ui、export-create-ui 涵蓋。
 * 每一條最後拿假後端的資料跟手算的固定答案比。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ADMIN, EXPORTS, ME_REF, SEG, SID, exp, norm, off, resetAll } from '../export-records-ui/fixtures'
import {
  LIN, atLogin, boxes, check, checked, clickDialog, clickEl, clickPage, controls, dialog, enabledExport, exportButton, findBox,
  goto, h1Text, loaded, mainEl, nameOf, openDialog, pageControl, pageText, pick, settle, startSend, until,
} from '../export-create-ui/fixtures'
import { CREATE, F, PREVIEW, VIEW, advance, openWorld, type IWorld } from './fixtures'

afterEach(resetAll)

const LONG = 60_000
const NEW1 = '01JG1EXPNEW000000000000001'
const NEW2 = '01JG1EXPNEW000000000000002'
const ADMIN_NAME = '陳柏翰'

const navLink = (href: string) => [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.getAttribute('href') === href)
async function viaNav(href: string) {
  await until(`導覽有 ${href}`, () => navLink(href))
  await clickEl(navLink(href)!)
  await settle()
}
const mainLink = (name: string) => controls().find((c) => c.tagName === 'A' && nameOf(c) === name)
async function clickLink(name: string) {
  await until(`連結「${name}」`, () => mainLink(name))
  await clickEl(mainLink(name)!)
  await settle()
}
/** 導覽「受眾」→ 清單點名稱 → 受眾頁 */
async function toAudience() {
  await viaNav('/audience')
  await clickLink(SEG)
  await until('受眾頁', () => window.location.pathname === VIEW && h1Text() === SEG)
  await settle()
}
/** 受眾頁「匯出名單」→ 勾選頁 */
async function toCreate() {
  await clickLink('匯出名單')
  expect(window.location.pathname).toBe(CREATE)
  await loaded()
}
/** 從受眾清單開始，走到勾好、可以匯出 */
async function fromAudience(...names: string[]) {
  const w = openWorld({ path: '/audience' })
  await clickLink(SEG)
  await until('受眾頁', () => h1Text() === SEG)
  await toCreate()
  await pick(...names)
  await until('可以匯出', enabledExport)
  return w
}
/** 可附欄位那一塊的勾選框（「手機」跟聯絡方式同名） */
const attributeBox = (name: string) =>
  [...mainEl().querySelectorAll<HTMLInputElement>('.ex-attrs input[type="checkbox"]')].find((i) => norm(i.closest('label')).startsWith(name))!
async function onExport(id: string) {
  await until('單筆頁', () => window.location.pathname === `/exports/${id}` && h1Text() === SEG)
  await settle()
}
/** 後端做好了，停在單筆頁等它輪詢到 */
async function made(w: IWorld, id: string) {
  w.finish(id)
  await advance(3500)
  await until('名單做好了', () => pageText().includes('名單做好了'))
}
/** 後端匯出的摘要：誰做的、狀態、版本、欄位、人數、放給誰 */
const records = (w: IWorld) =>
  w.exports.map((e) => ({
    id: e.export_id, by: e.created_by.display_name, status: e.status, version: e.segment_version,
    columns: e.columns.map((c) => c.header), exported: e.counts?.exported ?? null, readers: e.readers.map((r) => r.name),
  }))
const log = (w: IWorld, id: string) => (w.events[id] ?? []).map((e) => [e.action, e.reader, e.actor.display_name])
/** 寫入（扣掉人數預覽）：方法、路徑、內容 */
const writes = (w: IWorld) => w.writes().filter((c) => c.path !== PREVIEW).map((c) => [c.method, c.path, c.body])
function expectCsrf(w: IWorld) {
  expect(w.rejected, '有寫入沒帶對 CSRF 標頭').toEqual([])
  for (const c of w.writes()) expect(c.headers['X-XSRF-TOKEN'], `${c.method} ${c.path}`).toMatch(/^tok-\d+$/)
}

describe('管理員', () => {
  it('主流程：匯出名單 → 勾選 → 確認 → 製作中變完成 → 下載 → 放到出件區 → 收回 → 匯出紀錄看得到誰做的', async () => {
    const w = await fromAudience('Email', '手機', '姓名')
    await clickEl(attributeBox('手機'))
    await settle()
    expect(nameOf(exportButton()!)).toBe('匯出 7 人…')
    expect(w.calls('POST', PREVIEW).at(-1)!.body).toEqual({ segment_id: SID, identifiers: ['EMAIL', 'PHONE'] })
    expect(writes(w), '按確認之前沒有任何建立').toEqual([])

    await openDialog()
    expect(norm(dialog())).toContain('7 人')
    await clickDialog('開始製作')
    const body = { segment_id: SID, segment_version: 3, identifiers: ['EMAIL', 'PHONE'], attributes: [F.mobile.field_id, F.name.field_id] }
    expect(writes(w)).toEqual([['POST', EXPORTS, body]])
    await onExport(NEW1)
    expect(pageText()).toContain('正在製作名單')

    await made(w, NEW1)
    expect(pageText()).toContain('放進 7 人')
    expect(pageText()).toContain('手機（mobile）')

    await clickPage('下載 CSV')
    await advance(3000)
    expect(w.downloads.map((d) => d.href)).toEqual([`${EXPORTS}/${NEW1}/csv`])
    await until('紀錄有下載', () => norm(mainEl().querySelector('.sup-log')).includes('下載 CSV'))

    await clickPage(/^放給一個帳號/)
    await until('帳號清單', () => dialog()?.querySelector('input[type="radio"]'))
    const radio = [...dialog()!.querySelectorAll('label')].find((l) => norm(l).startsWith('agency_a'))!.querySelector('input')!
    await clickEl(radio)
    await clickDialog('放給這個帳號')
    await until('放好了', () => pageText().includes('agency_a 現在讀得到這份名單了'))
    expect(writes(w).slice(1)).toEqual([['PUT', `${EXPORTS}/${NEW1}/readers/agency_a`, undefined]])
    expect(records(w)[0].readers).toEqual(['agency_a'])

    await clickPage('收回 agency_a 的這份名單')
    await clickDialog('收回')
    await until('收回了', () => pageText().includes('已經收回'))
    expect(writes(w).slice(2)).toEqual([['DELETE', `${EXPORTS}/${NEW1}/readers/agency_a`, undefined]])

    await viaNav('/exports')
    await until('匯出紀錄', () => h1Text() === '匯出紀錄' && mainEl().querySelector('table.ex-list tbody a'))
    const row = norm(mainEl().querySelector('table.ex-list tbody tr'))
    for (const want of [SEG, ADMIN_NAME, '7 人']) expect(row).toContain(want)
    await clickLink(SEG)
    await onExport(NEW1)
    await until('紀錄讀完', () => mainEl().querySelectorAll('.sup-log li').length === 4)
    const lines = [...mainEl().querySelectorAll('.sup-log li')].map(norm)
    ;['從 agency_a 收回', '放給 agency_a', '下載 CSV', '匯出，放進名單 7 人'].forEach((what, i) => {
      expect(lines[i]).toContain(what)
      expect(lines[i]).toContain(ADMIN_NAME)
    })

    expectCsrf(w)
    expect(records(w)).toEqual([
      { id: NEW1, by: ADMIN_NAME, status: 'READY', version: 3, columns: ['Email', '手機', '手機（mobile）', '姓名'], exported: 7, readers: [] },
    ])
    expect(log(w, NEW1)).toEqual([
      ['UNSHARED', 'agency_a', ADMIN_NAME], ['SHARED', 'agency_a', ADMIN_NAME], ['DOWNLOADED', null, ADMIN_NAME],
    ])
  }, LONG)

  it('製作中回受眾頁是「名單製作中」並連到同一份；做好後又有人被封鎖，單筆頁的人數對得起來', async () => {
    const w = await fromAudience('Email', '手機')
    await startSend()
    await onExport(NEW1)

    await toAudience()
    await until('名單製作中', () => mainLink('名單製作中'))
    expect(mainLink('匯出名單')).toBeUndefined()
    await clickLink('名單製作中')
    await onExport(NEW1)
    expect(pageText()).toContain('正在製作名單')

    await made(w, NEW1)
    await toAudience()
    await until('做好後回到「匯出名單」', () => mainLink('匯出名單'))
    w.suppress('p2')

    await viaNav('/exports')
    await until('匯出紀錄', () => mainEl().querySelector('table.ex-list tbody a'))
    expect(norm(mainEl().querySelector('table.ex-list tbody tr'))).toContain('7 人')
    await clickLink(SEG)
    await onExport(NEW1)
    const summary = norm(mainEl().querySelector('[aria-label="名單人數"]'))
    expect(summary).toContain('現在會給6人')
    expect(summary).toContain('放進名單 7 人，做好之後又有 1 人被封鎖。')

    expectCsrf(w)
    expect(w.posts()).toHaveLength(1)
    expect(records(w)).toEqual([
      { id: NEW1, by: ADMIN_NAME, status: 'READY', version: 3, columns: ['Email', '手機'], exported: 7, readers: [] },
    ])
    expect(w.get(NEW1).counts).toMatchObject({ members: 10, suppressed: 1, no_identifier: 2, exported: 7, consent_unknown: 5 })
  }, LONG)

  it('勾選途中受眾被改：擋下 → 看過再送 → 名單記的是新版本', async () => {
    const w = await fromAudience('Email', '姓名')
    await openDialog()
    w.bump()
    await clickDialog('開始製作')
    await until('擋下', () => !dialog() && pageText().includes('剛被林佳穎改過，現在是第 4 版'))
    expect(w.exports).toEqual([])
    await until('條件換新', () => pageText().includes('分店版本4'))
    expect(checked()).toEqual(['Email', '姓名'])
    await until('重算好', enabledExport)

    await startSend()
    await onExport(NEW1)
    expect(pageText()).toContain('受眾第 4 版')
    await made(w, NEW1)

    expectCsrf(w)
    expect(w.posts().map((b) => b.segment_version)).toEqual([3, 4])
    expect(w.segment.updated_by).toEqual(LIN)
    expect(records(w)).toEqual([
      { id: NEW1, by: ADMIN_NAME, status: 'READY', version: 4, columns: ['Email', '姓名'], exported: 5, readers: [] },
    ])
  }, LONG)

  it('勾好之後欄位被調成高度敏感：擋下、點名、取消勾選 → 再送成功，名單沒有那一欄', async () => {
    const w = await fromAudience('Email', '會員等級', '姓名')
    await openDialog()
    w.setSensitivity('姓名', 'RESTRICTED')
    await clickDialog('開始製作')
    await until('點名', () => !dialog() && pageText().includes('「姓名」剛被改成高度敏感，不能匯出'))
    await until('取消勾選', () => !findBox('姓名'))
    expect(w.exports).toEqual([])
    expect(checked()).toEqual(['Email', '會員等級'])
    await until('可以再匯出', enabledExport)

    await startSend()
    await onExport(NEW1)
    await made(w, NEW1)
    expect(norm(mainEl())).not.toContain('姓名')

    expectCsrf(w)
    expect(w.posts().map((b) => b.attributes)).toEqual([[F.tier.field_id, F.name.field_id], [F.tier.field_id]])
    expect(records(w)).toEqual([
      { id: NEW1, by: ADMIN_NAME, status: 'READY', version: 3, columns: ['Email', '會員等級'], exported: 5, readers: [] },
    ])
  }, LONG)

  it('有做成但回應沒回來：關閉 → 查結果 → 到同一份；自己的名單只有 1 份', async () => {
    // 先前匯出過內容一樣的一份：不可以認成這次的
    const OLD = '01JG1EXPOLD000000000000001'
    const old = exp({ export_id: OLD, created_at: '2026-12-27T01:00:00Z', columns: [
      { kind: 'IDENTIFIER', key: 'EMAIL', header: 'Email', field_id: null, data_type: null, sensitivity: null },
    ] })
    const w = openWorld({ exports: [old] })
    await until('受眾頁', () => h1Text() === SEG)
    await toCreate()
    await pick('Email')
    await until('可以匯出', enabledExport)
    w.loseNextCreate = true
    await startSend()
    await until('不確定', () => norm(dialog()).includes('不確定有沒有開始製作'))
    expect(w.exports.map((e) => e.export_id), '後端其實做成了').toEqual([NEW1, OLD])
    await clickDialog('取消')
    expect(dialog()).toBeNull()
    await clickPage('查結果')
    await onExport(NEW1)
    await made(w, NEW1)

    expectCsrf(w)
    expect(w.posts()).toEqual([{ segment_id: SID, segment_version: 3, identifiers: ['EMAIL'], attributes: [] }])
    expect(w.exports.map((e) => [e.export_id, e.created_by.user_id])).toEqual([[NEW1, ADMIN.user_id], [OLD, ME_REF.user_id]])
    expect(records(w)[0]).toEqual({ id: NEW1, by: ADMIN_NAME, status: 'READY', version: 3, columns: ['Email'], exported: 5, readers: [] })
  }, LONG)

  it('沒做成：「再做一次」列出上次勾的欄位、不預先勾好 → 重做成功', async () => {
    const w = await fromAudience('Email', '手機', '姓名')
    await startSend()
    await onExport(NEW1)
    w.failMaking(NEW1)
    await advance(3500)
    await until('沒做成', () => pageText().includes('名單沒有做成'))

    await clickLink('再做一次')
    expect(window.location.pathname).toBe(CREATE)
    await loaded()
    expect(pageText()).toContain('上次勾了：Email、手機、姓名。')
    expect(boxes().filter((i) => i.checked)).toEqual([])
    expect(off(exportButton()!)).toBe(true)

    await check('Email', '手機', '姓名')
    await until('可以匯出', enabledExport)
    await startSend()
    await onExport(NEW2)
    await made(w, NEW2)

    expectCsrf(w)
    const body = { segment_id: SID, segment_version: 3, identifiers: ['EMAIL', 'PHONE'], attributes: [F.name.field_id] }
    expect(w.posts()).toEqual([body, body])
    expect(records(w)).toEqual([
      { id: NEW2, by: ADMIN_NAME, status: 'READY', version: 3, columns: ['Email', '手機', '姓名'], exported: 7, readers: [] },
      { id: NEW1, by: ADMIN_NAME, status: 'FAILED', version: 3, columns: ['Email', '手機', '姓名'], exported: null, readers: [] },
    ])
  }, LONG)
})

describe('編輯者、檢視者不打 /exports', () => {
  const OLD = '01JG1EXPOLD000000000000001'

  it.each(['EDITOR', 'VIEWER'] as const)('%s 走受眾頁：按不動、導覽沒有匯出紀錄', async (role) => {
    const w = openWorld({ role, path: '/audience', exports: [exp({ export_id: OLD })] })
    await clickLink(SEG)
    await until('受眾頁', () => h1Text() === SEG)
    await settle()
    const button = pageControl('匯出名單')!
    expect(off(button)).toBe(true)
    await clickEl(button)
    await advance(1000)
    expect(window.location.pathname).toBe(VIEW)
    expect(dialog()).toBeNull()
    expect(navLink('/audience')).toBeTruthy()
    expect(navLink('/exports')).toBeUndefined()

    // 在同一個工作階段把網址改成匯出的頁面
    for (const path of [CREATE, '/exports', `/exports/${OLD}`]) {
      await goto(path)
      await until(`${path} 的說明`, () => h1Text() === '只有管理員能匯出名單')
      await advance(1000)
    }
    expect(w.exportCalls()).toEqual([])
    expect(w.writes()).toEqual([])
    expect(atLogin()).toBe(false)
  }, LONG)

  it.each(
    (['EDITOR', 'VIEWER'] as const).flatMap((role) => [CREATE, '/exports', `/exports/${OLD}`].map((path) => [role, path] as const)),
  )('%s 直接開 %s', async (role, path) => {
    const w = openWorld({ role, path, exports: [exp({ export_id: OLD })] })
    await until('說明', () => h1Text() === '只有管理員能匯出名單')
    await advance(2000)
    expect(w.exportCalls()).toEqual([])
    expect(w.writes()).toEqual([])
  }, LONG)
})
