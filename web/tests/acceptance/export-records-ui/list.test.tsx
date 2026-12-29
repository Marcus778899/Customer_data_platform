// @vitest-environment jsdom
/** 匯出紀錄清單、導覽與角色。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  COUNTS, EID, EID2, EXPORTS, PAGE, SEG, SID, SID2, WANG, advance, button, csvExpired, exp, expectNoIds, expired, failed,
  hasButton, main, offline, open, preparing, press, problem, query, resetAll, screen, sees, share, status, waitFor, within, user,
  type Exp,
} from './fixtures'

afterEach(resetAll)

const id = (n: number) => `01JG1EXP0RT0000000000001${String(n).padStart(2, '0')}`
const lastList = (w: ReturnType<typeof open>) => new URLSearchParams(w.calls('GET', EXPORTS).at(-1)?.search ?? '')
const rowWith = (text: string) => screen.getAllByRole('row').find((r) => r.textContent?.includes(text))!
const six = (): Exp[] => [
  preparing({ export_id: id(1), segment_name: '製作中受眾' }),
  exp({ readers: [share('agency_a'), share('b_acct', 'REVOKED'), share('c_acct', 'MISSING')] }),
  exp({
    export_id: id(3), segment_name: '零人受眾', created_at: '2026-12-26T03:20:00Z',
    counts: { ...COUNTS, members: 6, suppressed: 4, no_identifier: 2, exported: 0, consent_unknown: 0 },
  }),
  csvExpired({ export_id: id(4), segment_name: '過期受眾', created_by: WANG }),
  failed('QUERY_TIMEOUT', { export_id: id(5), segment_name: '失敗受眾', created_at: '2026-12-14T10:02:00Z' }),
  expired({ export_id: id(6), segment_name: '到期受眾' }),
]
async function list(opts: Parameters<typeof open>[0] = {}) {
  const w = open({ path: '/exports', exports: six(), ...opts })
  await screen.findByRole('heading', { level: 1, name: '匯出紀錄' })
  await advance(500)
  return w
}

describe('清單', () => {
  it('一列一次：受眾與欄位、人數、現在能做什麼、誰匯出的；沒有下載鈕', async () => {
    await list()
    await sees('失敗受眾')
    const has = (name: string, ...texts: string[]) => {
      for (const t of texts) expect(rowWith(name).textContent).toContain(t)
    }
    has('製作中受眾', '做好才知道', '製作中')
    has(SEG, 'Email、手機、會員等級、姓名', '1,190', '受眾 1,248 人', '少 58 人', '可以使用', '2027-06-26', '放給 3 個帳號', '1 個讀得到', '陳柏翰')
    has('零人受眾', '少 6 人', '可以使用')
    has('過期受眾', 'CSV 已過期', '2027-06-13', '王怡婷')
    has('失敗受眾', '沒有名單', '沒有做成', '算太久')
    has('到期受眾', '已到期', '內容已刪除')
    expect(within(rowWith(SEG)).getByRole('link', { name: SEG }).getAttribute('href')).toBe(PAGE)
    expect(main()).not.toContain('下載 CSV')
    expect(main()).toContain('紀錄一直保留，不能修改或刪除')
    expectNoIds()
  })

  it.each([
    ['製作中', 'PREPARING', '製作中受眾', '零人受眾'],
    ['做好的', 'READY', '零人受眾', '失敗受眾'],
    ['沒有做成', 'FAILED', '失敗受眾', '零人受眾'],
    ['已到期', 'EXPIRED', '到期受眾', '零人受眾'],
  ])('篩選「%s」寫進網址、帶 status；重新整理保留', async (label, value, shown, hidden) => {
    const w = await list()
    await sees(hidden)
    await press(label)
    await waitFor(() => expect(query().get('status')).toBe(value))
    await waitFor(() => expect(lastList(w).get('status')).toBe(value))
    await waitFor(() => expect(main()).not.toContain(hidden))
    expect(main()).toContain(shown)
    expect(button(label).getAttribute('aria-pressed')).toBe('true')
    await press('全部')
    await waitFor(() => expect(query().get('status')).toBeNull())
    await sees(hidden)
  })

  it('直接開 ?status=', async () => {
    const w = await list({ path: '/exports?status=FAILED' })
    await sees('失敗受眾')
    expect(lastList(w).get('status')).toBe('FAILED')
    expect(button('沒有做成').getAttribute('aria-pressed')).toBe('true')
  })

  it('載入更多：接在後面、帶 cursor 與篩選', async () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      exp({ export_id: id(i + 10), segment_name: `受眾${String(i).padStart(2, '0')}號`, created_at: `2026-12-27T${String(23 - (i % 24)).padStart(2, '0')}:00:0${i > 23 ? 0 : 1}Z` }))
    const w = await list({ exports: many, path: '/exports?status=READY' })
    await sees('受眾00號')
    expect(screen.getAllByRole('row')).toHaveLength(21)
    await press('載入更多')
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(26))
    expect(lastList(w).get('cursor')).toBeTruthy()
    expect(lastList(w).get('status')).toBe('READY')
    expect(hasButton('載入更多')).toBe(false)
  })

  it('載入更多失敗：前面的保留、可重試', async () => {
    const many = Array.from({ length: 25 }, (_, i) => exp({ export_id: id(i + 10) }))
    const w = await list({ exports: many })
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(21))
    w.on('GET', EXPORTS, () => problem(500, 'INTERNAL_ERROR'))
    await press('載入更多')
    await sees('載入更多失敗')
    expect(screen.getAllByRole('row')).toHaveLength(21)
    w.off()
    await press('重試')
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(26))
  })

  it('還沒有匯出過', async () => {
    await list({ exports: [] })
    await sees('還沒有匯出過名單')
    expect(screen.getByRole('link', { name: '到受眾' }).getAttribute('href')).toBe('/audience')
  })

  it('篩選後沒有：可以看全部', async () => {
    await list({ exports: [exp()], path: '/exports?status=FAILED' })
    await sees('沒有「沒有做成」的匯出')
    expect(main()).not.toContain('還沒有匯出過名單')
    await press('看全部')
    await sees(SEG)
    expect(query().get('status')).toBeNull()
  })

  it('載入中', async () => {
    const w = open({ path: '/exports', before: (x) => x.on('GET', EXPORTS, () => new Promise<Response>(() => {})) })
    // 先等到真的在讀清單：App 確認登入時也有一個「載入中」
    await waitFor(() => expect(w.count('GET', EXPORTS)).toBeGreaterThan(0))
    await status('載入中')
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR'), true],
    ['斷線', offline, false],
  ] as const)('載入失敗（%s）可重試', async (_, make, hasId) => {
    const w = open({ path: '/exports', before: (x) => x.on('GET', EXPORTS, make) })
    await sees('暫時讀不到匯出紀錄')
    if (hasId) expect(main()).toContain('REQ-INTERNAL_ERROR')
    else expect(main()).not.toMatch(/請求(代碼|編號)/)
    w.off()
    await press('重試')
    await sees(SEG)
  })
})

describe('只看一個受眾', () => {
  const both = () => [exp(), exp({ export_id: EID2, segment_id: SID2, segment_name: '另一個受眾' })]

  it('帶 segment_id、寫受眾名稱（取第一筆）、可看全部', async () => {
    const w = await list({ exports: both(), path: `/exports?segment_id=${SID}` })
    await sees(`只看「${SEG}」`)
    expect(lastList(w).get('segment_id')).toBe(SID)
    expect(main()).not.toContain('另一個受眾')
    await user().click(screen.getByRole('link', { name: '看全部' }))
    await sees('另一個受眾')
    expect(query().get('segment_id')).toBeNull()
    expect(main()).not.toContain('只看「')
  })

  it('篩選狀態時保留受眾', async () => {
    const w = await list({ exports: both(), path: `/exports?segment_id=${SID}` })
    await press('做好的')
    await waitFor(() => expect(lastList(w).get('status')).toBe('READY'))
    expect(lastList(w).get('segment_id')).toBe(SID)
    expect(query().get('segment_id')).toBe(SID)
  })

  it('清單是空的：改讀受眾名稱', async () => {
    await list({ exports: [], path: `/exports?segment_id=${SID}` })
    await sees(`只看「${SEG}」`)
  })

  it('清單是空的而受眾已刪除：寫「這個受眾」', async () => {
    await list({ exports: [], audiences: {}, path: `/exports?segment_id=${SID}` })
    await sees(/只看\s*「?這個受眾/)
  })
})

describe('導覽與角色', () => {
  const navs = () => screen.getAllByRole('navigation', { name: /主要導覽/ })

  it.each(['/exports', PAGE])('管理員：「匯出紀錄」在欄位管理前面，%s 標為目前頁面', async (path) => {
    open({ path })
    await waitFor(() => expect(navs().length).toBeGreaterThan(0))
    for (const nav of navs()) {
      const names = within(nav).getAllByRole('link').map((a) => a.textContent?.replace(/[\d,]/g, '').trim())
      expect(names.indexOf('匯出紀錄')).toBe(names.indexOf('封鎖名單') + 1)
      expect(names.indexOf('欄位管理')).toBe(names.indexOf('匯出紀錄') + 1)
      const link = within(nav).getByRole('link', { name: '匯出紀錄' })
      expect(link.getAttribute('href')).toBe('/exports')
      expect(link.getAttribute('aria-current')).toBe('page')
    }
  })

  const paths = ['/exports', PAGE, `/exports?segment_id=${SID}`]
  it.each((['EDITOR', 'VIEWER'] as const).flatMap((r) => paths.map((p) => [r, p] as const)))(
    '%s 開 %s：整頁說明、不打 API、導覽不列', async (role, path) => {
      const w = open({ role, path, exports: [exp({ export_id: EID })] })
      await screen.findByRole('heading', { name: '只有管理員能匯出名單' })
      await advance(5000)
      expect(main()).toContain('名單裡是沒有遮罩的個資')
      expect(screen.getByRole('link', { name: /回受眾/ }).getAttribute('href')).toBe('/audience')
      expect(w.api.calls.filter((c) => /\/api\/v1\/(exports|outbound-readers|audiences)/.test(c.path))).toEqual([])
      expect(screen.queryByRole('link', { name: '匯出紀錄' })).toBeNull()
      expect(screen.queryByRole('button', { name: /下載|放給|收回/ })).toBeNull()
    })
})
