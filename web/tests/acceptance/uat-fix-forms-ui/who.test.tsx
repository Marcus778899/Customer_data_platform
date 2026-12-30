// @vitest-environment jsdom
/**
 * F-13「誰、什麼時候」：docs/ui/uat-fix-v0.5.0.md 1.3、2.2 表。整句比對，含空格。
 * 時間固定：現在是 2026-12-30 12:00（本機時區），紀錄是 12-29 10:20 或今天 10:20。
 */
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as aud from '../audience-builder-ui/fixtures'
import * as holds from '../entry-hold-ui/fixtures'
import * as sup from '../suppression-list-ui/fixtures'

const PAST = new Date(2026, 11, 29, 10, 20).toISOString()
const TODAY = new Date(2026, 11, 30, 10, 20).toISOString()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 12, 0))
})
afterEach(() => {
  cleanup()
  holds.teardown()
  holds.resetEnv()
  sup.resetAll()
  aud.reset()
  vi.useRealTimers()
})

const WHY = '客戶到店要求恢復'
const BOSS = { user_id: '01JD0USER0000000000000003', display_name: '王大明' }
const texts = (els: Iterable<Element>) => [...els].map((e) => e.textContent)
const exact = (text: string) => (_: string, el: Element | null) =>
  el?.textContent === text && [...el.children].every((c) => c.textContent !== text)
/** 找出整個元素文字剛好是這一句的地方 */
const sentence = (text: string) => screen.findByText(exact(text))

describe('等待放行：已處理清單', () => {
  async function cellOf(over: Partial<holds.Hold>) {
    holds.openHolds({ holds: [holds.resolved('RELEASED', over)], path: '/entry-holds?tab=done' })
    return waitFor(() => {
      const cell = document.querySelector<HTMLElement>('td[data-label="處理"]')
      expect(cell).not.toBeNull()
      return cell!
    })
  }

  it('第一行時間、第二行名字、第三行說明', async () => {
    const cell = await cellOf({ resolved_at: TODAY, note: '匯入 12 月新會員。' })
    expect(cell.textContent).toBe('今天 10:20王小華匯入 12 月新會員。')
    expect(texts(cell.querySelectorAll('small'))).toEqual(['王小華', '匯入 12 月新會員。'])
  })
  it('管理金鑰', async () => {
    const cell = await cellOf({ resolved_at: TODAY, resolved_by: null, status: 'SKIPPED' })
    expect(cell.textContent).toBe('今天 10:20管理金鑰')
    expect(texts(cell.querySelectorAll('small'))).toEqual(['管理金鑰'])
  })
  it('沒有時間：只寫名字', async () => {
    const cell = await cellOf({ resolved_at: null })
    expect(cell.textContent).toBe('王小華')
  })
})

describe('放行對話框：別人已經處理了', () => {
  async function closed(over: Partial<holds.Hold>, status: 'RELEASED' | 'SKIPPED' = 'RELEASED') {
    const { world } = holds.openHolds()
    await holds.openRelease()
    world.patch(holds.hold().hold_id, holds.resolved(status, over))
    await holds.submitRelease()
    await holds.findDialog(/這批客戶已經/)
    return holds.dlg()
  }

  it.each<[string, Partial<holds.Hold>, 'RELEASED' | 'SKIPPED', string]>([
    ['放行', { resolved_at: TODAY }, 'RELEASED', '王小華 今天 10:20 放行了 12,480 人，你這次的操作沒有送出。'],
    ['略過、有說明', { resolved_at: TODAY, note: '舊資料。' }, 'SKIPPED', '王小華 今天 10:20 略過了 12,480 人，你這次的操作沒有送出。說明：「舊資料。」'],
    ['管理金鑰', { resolved_at: TODAY, resolved_by: null }, 'RELEASED', '管理金鑰 今天 10:20 放行了 12,480 人，你這次的操作沒有送出。'],
    ['沒有時間', { resolved_at: null }, 'RELEASED', '王小華 放行了 12,480 人，你這次的操作沒有送出。'],
  ])('%s', async (_name, over, status, want) => {
    const d = await closed(over, status)
    expect(texts(d.querySelectorAll('p'))).toContain(want)
  })
})

describe('封鎖名單', () => {
  it.each([
    ['有名字', BOSS, '王大明'],
    ['管理金鑰', null, '管理金鑰'],
  ])('已解除清單的格子（%s）：時間、名字、原因各一行', async (_n, by, name) => {
    sup.open({ items: [sup.lifted({ lifted_at: PAST, lifted_by: by, lift_reason: WHY })], path: '/suppressions?status=LIFTED' })
    const cell = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('td[data-label="解除"]')
      expect(el).not.toBeNull()
      return el!
    })
    expect(cell.textContent).toBe(`12-29 10:20${name}「${WHY}」`)
    expect(texts(cell.querySelectorAll('small'))).toEqual([name, `「${WHY}」`])
  })

  it.each([
    ['有名字', BOSS, '王大明'],
    ['管理金鑰', null, '管理金鑰'],
  ])('解除對話框：這一筆已經被解除（%s）', async (_n, by, name) => {
    const item = sup.sup()
    const w = sup.open({ items: [item] })
    const open = await screen.findByRole('button', { name: /解除.*林志明|林志明.*解除/ })
    w.lift([item.suppression_id], WHY)
    w.items = w.items.map((s) => ({ ...s, lifted_at: PAST, lifted_by: by }))
    await sup.userEvent.click(open)
    await sup.inDialog('已經解除了。')
    await sup.inDialog(`${name} 12-29 10:20 解除，原因「${WHY}」。`)
  })

  it.each([
    ['有名字', sup.LIN_REF, '林佳穎'],
    ['管理金鑰', null, '管理金鑰'],
  ])('整批解除的摘要（%s）', async (_n, by, name) => {
    sup.open({ imports: [sup.imp({ created_at: PAST, created_by: by })], path: '/suppressions?tab=imports' })
    await sup.press(`整批解除「${sup.FILE}」`)
    await sup.findDialog()
    await sup.inDialog(`${sup.FILE}${name} 12-29 10:20 上傳`)
  })

  it.each([
    ['有名字', sup.LIN_REF, '林佳穎'],
    ['管理金鑰', null, '管理金鑰'],
  ])('上傳完成的右欄（%s）', async (_n, by, name) => {
    const w = sup.open({ role: 'EDITOR', path: '/suppressions/import' })
    const made = sup.imp({ created_at: PAST, created_by: by, note: null, file_name: 'a.csv', total: 1, added: 1, duplicated: 0, invalid: 0 })
    w.on('POST', sup.IMPORTS, () => sup.json({ import: made, result: sup.importResult('EMAIL', ['a@x.com']) }, 201))
    await screen.findByRole('heading', { level: 1, name: '上傳名單' })
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>('input[type="file"]')
      expect(el).not.toBeNull()
      return el!
    })
    await sup.userEvent.upload(input, new File(['Email\na@x.com\n'], 'a.csv', { type: 'text/csv' }))
    // 只有一欄時欄位本來要自己選、之後會自動選好：兩種都走得過
    await sup.userEvent.click(await screen.findByRole('radio', { name: /Email/ }))
    await sup.userEvent.selectOptions(screen.getByRole('combobox', { name: '這一欄是什麼' }), 'EMAIL')
    await sup.press(/^加入 1 /)
    expect(await sentence(`${name} 12-29 10:20 上傳`)).toBeTruthy()
  })

  it.each([
    ['有名字', BOSS, '王大明'],
    ['管理金鑰', null, '管理金鑰'],
  ])('客戶頁的解除紀錄（%s）', async (_n, by, name) => {
    sup.open({ items: [sup.lifted({ lifted_at: PAST, lifted_by: by, lift_reason: WHY })], path: `/customers/${sup.PID}` })
    const by_ = await waitFor(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.by, li > div')].find((e) => e.textContent!.includes(`「${WHY}」`) && e.textContent!.includes('解除'))
      expect(el).toBeTruthy()
      return el!
    })
    expect(by_.textContent).toBe(`${name} 12-29 10:20 解除「${WHY}」`)
  })
})

describe('受眾儲存衝突', () => {
  it('「陳柏翰 12-29 10:20 改過這個受眾」', async () => {
    const api = aud.mockApi()
    let conflicted = false
    api.override = (c) => {
      if (c.method === 'PUT') {
        conflicted = true
        return aud.problem(409, 'AUDIENCE_CONFLICT')
      }
      if (conflicted && c.path === `/api/v1/audiences/${aud.S.vip}`) return aud.json({ updated_by: aud.WHO, updated_at: PAST })
      return null
    }
    const u = aud.user()
    aud.start(`/audience/${aud.S.vip}/edit`)
    await u.type(await screen.findByLabelText('受眾名稱'), '2')
    await u.click(aud.button('儲存受眾'))
    expect((await sentence('陳柏翰 12-29 10:20 改過這個受眾')).tagName).toBe('STRONG')
  })
})

describe('退訂欄位卡片', () => {
  const items = (card: HTMLElement) => texts(within(card).getAllByRole('listitem'))
  const card = async (name: string) =>
    (await screen.findByRole('button', { name })).closest('li.hold') as HTMLElement

  it.each([
    ['有名字', BOSS, '王大明'],
    ['管理金鑰', null, '管理金鑰'],
  ])('指定與移除（%s）：「時間 動作」一項、名字一項', async (_n, by, name) => {
    sup.open({
      path: '/fields?tab=opt-out',
      rules: [
        sup.rule({ created_at: PAST, created_by: by }),
        sup.removed({ removed_at: PAST, removed_by: by }),
      ],
    })
    expect(items(await card('移除退訂欄位「行銷同意」'))).toEqual(['12-29 10:20 指定', name])
    expect(items(await card('整批解除「舊版行銷同意」封鎖的 54 人'))).toEqual(['12-29 10:20 移除', name])
  })
})
