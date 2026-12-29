// @vitest-environment jsdom
/** 單筆頁：製作中、失敗、完成與人數、過期與到期、找不到、誰做過什麼。 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  COUNTS, EID, EVENTS, ONE, PAGE, READERS, SID, WANG, act, advance, body, button, csvExpired, ev, exp, expectNoIdsOutsideAdvanced,
  expired, failed, hasButton, later, main, off, offline, open, preparing, press, problem, ready, resetAll, screen, sees, share,
  status, waitFor,
} from './fixtures'

afterEach(resetAll)

const href = (name: string | RegExp) => screen.getByRole('link', { name }).getAttribute('href')
const before = (a: string, b: string) => {
  expect(main()).toContain(a)
  expect(main()).toContain(b)
  expect(main().indexOf(a)).toBeLessThan(main().indexOf(b))
}

describe('製作中', () => {
  const making = async () => {
    const w = open({ exports: [preparing()], events: [] })
    await sees('正在製作名單')
    await advance(500)
    return w
  }
  const visibility = async (v: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  }

  it('每 3 秒重讀；列出勾的欄位；沒有下載鈕', async () => {
    const w = await making()
    expect(main()).toContain('製作中')
    for (const h of ['Email', '手機', '會員等級', '姓名']) expect(main()).toContain(h)
    expect(hasButton('下載 CSV')).toBe(false)
    expect(hasButton(/放給一個帳號/)).toBe(false)
    const n = w.count('GET', ONE)
    await advance(9000)
    expect(w.count('GET', ONE) - n).toBeGreaterThanOrEqual(2)
    expect(w.count('GET', ONE) - n).toBeLessThanOrEqual(4)
  })

  it('分頁在背景時暫停，回來再繼續', async () => {
    const w = await making()
    await visibility('hidden')
    await advance(500)
    const n = w.count('GET', ONE)
    await advance(30_000)
    expect(w.count('GET', ONE)).toBe(n)
    await visibility('visible')
    await advance(7000)
    expect(w.count('GET', ONE)).toBeGreaterThan(n)
    Reflect.deleteProperty(document, 'hidden')
  })

  it('離開就停', async () => {
    const w = await making()
    await act(async () => {
      window.history.pushState(null, '', '/account/password')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await advance(1000)
    const n = w.count('GET', ONE)
    await advance(30_000)
    expect(w.count('GET', ONE)).toBe(n)
  })

  it('做好時原地換成名單，用 status 唸一次、不搶焦點；之後不再重讀', async () => {
    const w = await making()
    const focused = document.activeElement
    w.patch(exp())
    await advance(4000)
    await status('名單做好了，放進 1,190 人。')
    await sees('現在會給')
    expect(main()).not.toContain('正在製作名單')
    expect(hasButton('下載 CSV')).toBe(true)
    expect(window.location.pathname).toBe(PAGE)
    expect(document.activeElement).toBe(focused)
    await advance(1000)
    const n = w.count('GET', ONE)
    await advance(15_000)
    expect(w.count('GET', ONE)).toBe(n)
  })

  it('滿 1 分鐘改寫「比平常久」', async () => {
    await making()
    await advance(30_000)
    expect(main()).not.toContain('比平常久')
    await advance(35_000)
    await sees('比平常久')
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['斷線', offline],
  ])('重讀遇到 %s：不當成沒做成，繼續重試', async (_, make) => {
    const w = await making()
    w.on('GET', ONE, make)
    await advance(4000)
    await sees('暫時連不上，正在重試。製作不受影響。')
    expect(main()).not.toContain('沒有做成')
    w.off()
    w.patch(exp())
    await advance(5000)
    await sees('現在會給')
  })

  it('重讀到 FAILED：換成失敗', async () => {
    const w = await making()
    w.patch(failed('QUERY_TIMEOUT'))
    await advance(4000)
    await sees('算太久，名單沒有做成')
  })
})

describe('沒有做成', () => {
  it.each([
    ['QUERY_TIMEOUT', '算太久，名單沒有做成', true, true],
    ['TOO_MANY_ROWS', '人太多，名單沒有做成', true, true],
    ['PROCESSING_FAILED', '製作時出了問題，名單沒有做成', true, false],
  ] as const)('%s：說明與下一步', async (code, title, again, edit) => {
    open({ exports: [failed(code)], events: [] })
    await screen.findByRole('heading', { name: title })
    if (again) expect(href('再做一次')).toBe(`/audience/${SID}/export`)
    if (edit) expect(href('編輯受眾')).toBe(`/audience/${SID}/edit`)
    else expect(screen.queryByRole('link', { name: '編輯受眾' })).toBeNull()
    if (code === 'TOO_MANY_ROWS') expect(main()).toContain('1,000,000')
    if (code === 'PROCESSING_FAILED') expect(main()).toContain('匯出 ID')
    expect(hasButton('下載 CSV')).toBe(false)
    expect(hasButton(/放給一個帳號/)).toBe(false)
    expectNoIdsOutsideAdvanced()
  })
})

describe('完成', () => {
  it('人數減得起來、三個時間、欄位各有幾人與留空、進階資訊', async () => {
    open()
    await ready()
    await sees('現在會給')
    expect(main()).toContain('1,187')
    expect(main()).toContain('放進名單 1,190 人，做好之後又有 3 人被封鎖')
    expect(main()).toMatch(/受眾裡的人\D*1,248/)
    expect(main()).toMatch(/被封鎖的，不放\D*−37/)
    expect(main()).toMatch(/Email、手機都沒有的，不放\D*−21/)
    expect(main()).toContain('其中 412 人不知道有沒有同意收行銷訊息')
    expect(main()).toMatch(/名單做好之後才被封鎖的\D*−3(?!\d)/)
    for (const t of ['名單的時間', 'CSV 可下載到', '名單保留到', '2027-01-04', '2027-06-26']) expect(main()).toContain(t)
    // 留空 = exported − people
    expect(main()).toMatch(/Email\s*1,102\s*88/)
    expect(main()).toMatch(/手機\s*986\s*204/)
    expect(main()).toContain('會員等級')
    expect(main()).toContain('檔案裡是沒有遮罩的個資')
    expect(main()).toContain('受眾第 3 版')
    expect(main()).toContain('可以使用')
    expect(href('再匯出一次')).toBe(`/audience/${SID}/export`)
    expect(screen.getByText('進階資訊').closest('details')!.textContent).toContain(EID)
    expectNoIdsOutsideAdvanced()
  })

  it('只勾一種聯絡方式', async () => {
    open({ exports: [exp({ columns: [exp().columns[0]] })] })
    await ready()
    await sees('沒有 Email 的，不放')
  })

  it('做好後沒有人再被封鎖', async () => {
    open({ suppressedSince: 0 })
    await ready()
    await sees('放進名單的人現在都還在')
    expect(main()).toContain('1,190')
  })

  it('被封鎖人數暫時算不出來：不寫 0、不寫現在會給；再算一次；出件區人數用放進名單並註明', async () => {
    const w = open({ suppressedSince: null })
    await ready()
    await sees('暫時算不出來')
    expect(main()).toContain('可能會再少幾人')
    expect(main()).not.toContain('現在會給')
    expect(main()).not.toContain('放進名單的人現在都還在')
    expect(main()).not.toMatch(/才被封鎖的[^0-9−-]{0,10}[−-]?0(?![0-9,])/)
    await press(/放給一個帳號/)
    await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('可能會再少幾人'))
    expect(screen.getByRole('dialog').textContent).toContain('1,190')
    await press('取消', screen.getByRole('dialog'))
    w.suppressedSince = 3
    await press('再算一次')
    await sees('現在會給')
    expect(main()).toContain('1,187')
  })

  it('0 人也算完成', async () => {
    open({
      suppressedSince: 0,
      exports: [exp({ counts: { ...COUNTS, members: 6, suppressed: 4, no_identifier: 2, exported: 0, consent_unknown: 0 } })],
    })
    await ready()
    await sees('名單是空的，CSV 只會有欄名那一列')
    expect(hasButton('下載 CSV')).toBe(true)
  })

  it('欄名用回應的 header', async () => {
    const columns = [exp().columns[0], { ...exp().columns[2], header: '手機（mobile）' }]
    open({ exports: [exp({ columns })] })
    await ready()
    await sees('手機（mobile）')
  })
})

describe('過期、到期、找不到', () => {
  it('CSV 過期：下載停用並說明，仍可放到出件區', async () => {
    const w = open({ exports: [csvExpired()] })
    await ready()
    await sees('CSV 已過期')
    expect(off(button('下載 CSV'))).toBe(true)
    expect(main()).toContain('過期，平台不再產生')
    expect(main()).toContain('仍然可以放到出件區')
    expect(off(button(/放給一個帳號/))).toBe(false)
    await press('下載 CSV').catch(() => {})
    await advance(1000)
    expect(w.downloads).toHaveLength(0)
  })

  it.each([
    ['已刪除', '2026-12-17T02:30:00Z', /名單內容已經在 12-17 刪除/],
    ['還沒刪完', null, /已經讀不到，正在刪除/],
  ])('名單到期（%s）：人數、欄位、紀錄照留', async (_, purged, text) => {
    open({
      exports: [expired({ purged_at: purged })],
      events: [ev('UNSHARED', { reader: 'agency_a' }), ev('DOWNLOADED', { actor: WANG })],
    })
    await ready()
    await sees(text)
    expect(main()).toContain('已到期')
    expect(main()).toContain('當時放進名單')
    expect(main()).toMatch(/受眾裡的人\D*1,248/)
    expect(main()).toContain('會員等級')
    await sees('從 agency_a 收回')
    await sees('已經沒有帳號讀得到。當時放給誰，看下面的紀錄。')
    expect(hasButton('下載 CSV')).toBe(false)
    expect(hasButton(/放給一個帳號|收回|移除|重新放/)).toBe(false)
    expect(href('再匯出一次')).toBe(`/audience/${SID}/export`)
  })

  it('找不到（404）', async () => {
    open({ exports: [] })
    await screen.findByRole('heading', { name: '找不到這份名單' })
    expect(href('看匯出紀錄')).toBe('/exports')
  })

  it('載入中', async () => {
    open({ before: (w) => w.on('GET', ONE, later(3000, () => new Response(JSON.stringify({ export: w.get(), suppressed_since: 3 })))) })
    await status('載入中')
    await advance(4000)
    await sees('現在會給')
  })

  it.each([
    ['500', () => problem(500, 'INTERNAL_ERROR'), true],
    ['斷線', offline, false],
  ] as const)('載入失敗（%s）可重試', async (_, make, hasId) => {
    const w = open({ before: (x) => x.on('GET', ONE, make) })
    await sees('暫時讀不到這份名單')
    if (hasId) expect(main()).toContain('REQ-INTERNAL_ERROR')
    else expect(main()).not.toMatch(/請求(代碼|編號)/)
    w.off()
    await press('重試')
    await sees('現在會給')
  })
})

describe('誰做過什麼', () => {
  const events = () => [
    ev('DOWNLOADED', { actor: WANG, at: '2026-12-28T07:20:00Z' }),
    ev('SHARED', { reader: 'agency_a', at: '2026-12-28T06:52:00Z' }),
    ev('UNSHARED', { reader: 'callcenter_b', at: '2026-12-28T06:50:00Z' }),
  ]

  it('新到舊，最後一列是匯出本身', async () => {
    open({ events: events(), exports: [exp({ readers: [share('agency_a')] })] })
    await ready()
    await sees('匯出，放進名單 1,190 人')
    before('下載 CSV', '匯出，放進名單 1,190 人')
    before('放給 agency_a', '從 callcenter_b 收回')
    before('從 callcenter_b 收回', '匯出，放進名單 1,190 人')
    expect(main()).toContain('王怡婷')
  })

  it('載入更多；全部載入後才有匯出那一列', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ev('SHARED', { reader: `acct_${String(i).padStart(2, '0')}` }))
    const w = open({ events: many })
    await ready()
    await sees('放給 acct_00')
    expect(main()).not.toContain('放給 acct_24')
    expect(main()).not.toContain('匯出，放進名單')
    await press('載入更多')
    await sees('放給 acct_24')
    expect(main()).toContain('放給 acct_00')
    expect(main()).toContain('匯出，放進名單 1,190 人')
    expect(w.calls('GET', EVENTS).at(-1)!.search).toContain('cursor=')
  })

  it('還沒有人下載', async () => {
    open({ events: [] })
    await ready()
    await sees('還沒有人下載，也沒有放給任何帳號')
  })

  it('紀錄自己失敗時只在那一塊重試', async () => {
    const w = open({ events: events(), before: (x) => x.on('GET', EVENTS, () => problem(500, 'INTERNAL_ERROR')) })
    await ready()
    await sees('暫時讀不到操作紀錄')
    expect(main()).toContain('現在會給')
    expect(main()).toContain('放到出件區')
    expect(w.count('GET', READERS)).toBeGreaterThan(0)
    w.off()
    const ones = w.count('GET', ONE)
    await press('重試')
    await sees('放給 agency_a')
    expect(w.count('GET', ONE)).toBe(ones)
    expect(body()).not.toContain('暫時讀不到操作紀錄')
  })
})
