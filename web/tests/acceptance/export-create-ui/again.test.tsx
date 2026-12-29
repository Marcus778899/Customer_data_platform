// @vitest-environment jsdom
/** 「再做一次」帶上次勾的欄位（定案 G13）。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  CREATE, FIELDS, PAGE, baseFields, boxes, clickPage, debounce, fail, failed, goto, loaded, openCreate, pageControl, pageText, resetAll, settle,
  until, exp, screen, user, type COpts,
} from './fixtures'

afterEach(resetAll)

const LAST = /上次勾了/
const columns = () => [
  ...exp().columns.map((c) => ({ ...c, field_id: baseFields().find((f) => f.key === c.key)?.field_id ?? c.field_id })),
  { kind: 'ATTRIBUTE' as const, key: 'id_card_no', header: '身分證字號', field_id: '01JG0F1E1D0000000000000006', data_type: 'STRING', sensitivity: 'PII' },
  { kind: 'ATTRIBUTE' as const, key: 'gone', header: '已經移除的欄位', field_id: '01JG0F1E1D0000000000000099', data_type: 'STRING', sensitivity: 'PUBLIC' },
]
async function redo(opts: COpts = {}) {
  const w = openCreate({ path: PAGE, exports: [failed('QUERY_TIMEOUT', { columns: columns() })], ...opts })
  await until('再做一次', () => pageControl('再做一次'))
  await clickPage('再做一次')
  await until('勾選頁', () => window.location.pathname === CREATE)
  return w
}

describe('再做一次', () => {
  it('列出上次勾的欄位、都不預先勾；不能匯出的標明', async () => {
    await redo()
    await loaded()
    const t = pageText()
    expect(t).toMatch(LAST)
    for (const h of ['Email', '手機', '會員等級', '姓名', '身分證字號', '已經移除的欄位']) expect(t).toContain(h)
    expect(boxes().filter((b) => b.checked)).toHaveLength(0)
    expect(t).toMatch(/身分證字號.{0,2}現在不能匯出/)
    expect(t).toMatch(/已經移除的欄位.{0,2}現在不能匯出/)
    expect(t).not.toMatch(/會員等級.{0,2}現在不能匯出/)
    expect(t).not.toMatch(/姓名.{0,2}現在不能匯出/)
  })

  it.each([['讀取中', () => new Promise<Response>(() => {})], ['失敗', fail['500']]] as const)('欄位%s：不標', async (_, make) => {
    await redo({ before: (w) => w.on('GET', FIELDS, make) })
    await until('上次勾了', () => LAST.test(pageText()))
    await settle()
    expect(pageText()).not.toContain('現在不能匯出')
  })

  it('直接開網址：不顯示', async () => {
    openCreate({ exports: [failed('QUERY_TIMEOUT', { columns: columns() })] })
    await loaded()
    expect(pageText()).not.toMatch(LAST)
  })

  it.each([['字串', { columns: 'x' }], ['元素不對', { columns: [null, 1] }], ['別的東西', { foo: 1 }]])('state 格式不對（%s）：不顯示、頁面正常', async (_, state) => {
    openCreate()
    await loaded()
    await goto('/account/password')
    window.history.pushState(state, '', CREATE)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await settle()
    await loaded()
    await debounce()
    expect(pageText()).not.toMatch(LAST)
  })

  it('登入過期、登入後回來：不顯示', async () => {
    const w = openCreate({
      path: PAGE, exports: [failed('QUERY_TIMEOUT', { columns: columns() })],
      before: (world) => world.on('GET', FIELDS, fail['401']),
    })
    await until('再做一次', () => pageControl('再做一次'))
    await clickPage('再做一次')
    await until('登入頁', () => window.location.pathname === '/login')
    expect(w.api.calls.length).toBeGreaterThan(0)
    w.off('GET', FIELDS)
    const u = user()
    await u.type(screen.getByLabelText('Email'), 'boss@example.com')
    await u.type(screen.getByLabelText('密碼'), 'pw-123456789')
    w.api.loginAs = w.api.me!
    await u.click(screen.getByRole('button', { name: '登入' }))
    await until('回到勾選頁', () => window.location.pathname === CREATE)
    await loaded()
    expect(pageText()).not.toMatch(LAST)
  })
})
