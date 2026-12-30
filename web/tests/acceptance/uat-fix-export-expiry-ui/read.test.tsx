// @vitest-environment jsdom
/**
 * 到期自己重讀（docs/ui/uat-fix-v0.5.0.md 2.3、F-14）：什麼時候讀、讀幾次。
 * 規格沒寫清楚的 8 處照 .agent/reports/uat-fix-export-expiry-ui.decisions.md（下面寫「裁定 N」）。
 * 次數：每個期限自動讀最多 4 次；打開頁面、手動重讀、切換分頁都不算；
 * 兩次自動讀之間、以及到期後的任何一次讀取之後，至少隔 30 秒。
 *
 * 窮舉表。代號後面是測試所在的檔：R = 本檔，D = doing.test.tsx，V = view.test.tsx。
 *
 * 一、誰先到期 × 分頁
 * |              | 一直在前景 | 在背景、到期後才回來 | 來回切換好幾次 |
 * |--------------|-----------|---------------------|---------------|
 * | CSV 先到     | R 邊界    | R 背景              | R 切換        |
 * | 名單到       | R 邊界    | R 背景              | R 切換        |
 * | 兩個接著到   | R 接著到  | R 兩個都過了        | 不測：切換只影響「何時讀」，不分是哪個期限，上兩列已涵蓋 |
 *
 * 二、重讀結果（次數與間隔不分 CSV／名單，以 CSV 為主，換期限另測）
 * | 已到期                     | R 邊界 |
 * | 後端還說可以用：第 1～4 次 | R 重試 |
 * | 用完之後（含再切分頁）     | R 重試、R 切換 |
 * | CSV 用完後改排名單期限（裁定 1）：一直可用、一直斷線 | R 用完改排名單 |
 * | 換下一個期限重新算         | R 接著到 |
 * | 逾時、斷線、500            | R 讀失敗（也算一次、畫面照舊）；中途成功 R 讀失敗 |
 * | 401、403                   | D 沒開對話框／開著沒送過／正在送出 |
 * | 404（裁定 2）：第一次、重試中 | D 換成找不到 |
 *
 * 三、當下在做什麼 × 誰到期
 * |                        | CSV | 名單 |
 * |------------------------|-----|------|
 * | 沒開對話框             | R、V | R、V |
 * | 開著放的對話框         | D   | D（含按下去被擋） |
 * | 開著收回的對話框       | 不測：跟放的對話框同一條路（不關、照讀） | D |
 * | 正在送出               | D   | D（含 401、403） |
 * | 不確定（對話框還開著） | D   | D |
 * | 不確定（頁面上的卡）   | D   | D |
 * | 不確定解除之後         | D：到期前解除、到期後重讀仍可用、再試一次成功 | D：到期後重讀得到已到期 |
 * | 準備下載…              | D   | D |
 * | 手動重讀還沒回來       | D（成功、已過期、失敗、自動那次先失敗） | 不測：同一顆按鈕同一條路 |
 * | 手動重讀不算次數（裁定 5）| D：到期前、重試中各按一次 | 不測：次數的算法不分期限 |
 * | 製作中 → 做好          | D、V | 不測：剛做好的名單 180 天後才到期 |
 * | 回應剛到、畫面未更新完 | D：切分頁 | D：按 Esc、切分頁 |
 *
 * 四、打開時就已經過期／沒有做成
 * | CSV 已過期 → 只排名單期限 | R、V |
 * | 名單已到期、沒有做成      | R 不用排（不重讀） |
 * | 瀏覽器時鐘較快、打開時已過期限但後端說可以用（裁定 6） | R 時鐘（CSV、名單） |
 * | 瀏覽器時鐘較慢            | 不測（裁定 8：不處理；按下去時後端會擋並寫原因，是既有行為） |
 *
 * 五、其他：超過 24 小時分段、超過 24.8 天、離開頁面、清單頁不自己換（都在 R）；焦點、讀屏、「還有多久」（V）。
 *     焦點在還在畫面上的東西時不動（裁定 3）：V 焦點。兩個一起換只唸名單那句（裁定 7）：V 讀屏。
 *     背景回來、上一次讀取在到期前且不到 30 秒 → 馬上讀（裁定 4）：R 背景。
 *     離開頁面只驗「不再讀」：「還有多久」的計時器有沒有清掉，使用者看不到。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DAY, EXPORTS, HOUR, MIN, NOW, ONE, SEC, T, act, advance, csvAt, csvGone, download, exp, expired, failed, hang, iso,
  jump, json, listAt, listGone, offline, open, problem, reads, ready, resetAll, screen, seesCsvExpired, seesListExpired, serve,
  start, until, visibility,
} from './clock'

afterEach(resetAll)

const WHO = [
  ['CSV', () => csvAt(T), csvGone, seesCsvExpired],
  ['名單', () => listAt(T), listGone, seesListExpired],
] as const

describe('邊界：到期後多等 1 秒', () => {
  it.each(WHO)('%s：到期前 1 秒、剛好到期、到期後 0.9 秒都不讀；之後讀一次就換，不再讀', async (_, make, gone, sees) => {
    const w = await start({ exports: [make()] })
    const at = serve(w)
    gone(w)
    await until(T - SEC)
    expect(at).toHaveLength(0)
    await until(T)
    expect(at).toHaveLength(0)
    await until(T + 900)
    expect(at).toHaveLength(0)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    expect(at[0]).toBeGreaterThanOrEqual(T + SEC)
    expect(at[0]).toBeLessThanOrEqual(T + 1500)
    sees()
    await until(T + 5 * MIN)
    expect(at).toHaveLength(1)
  })
})

/** 相鄰兩次讀取隔 30 秒 */
function every30(at: number[]) {
  for (let i = 1; i < at.length; i++) {
    expect(at[i] - at[i - 1], `第 ${i + 1} 次`).toBeGreaterThanOrEqual(30 * SEC)
    expect(at[i] - at[i - 1], `第 ${i + 1} 次`).toBeLessThanOrEqual(31 * SEC)
  }
}

describe('重試：後端還說可以用', () => {
  it.each(WHO)('%s：到期那次之後每 30 秒一次、最多 3 次，總共 4 次', async (_, make) => {
    const w = await start({ exports: [make()] })
    const at = serve(w)
    await until(T + 10 * MIN)
    expect(at).toHaveLength(4)
    expect(at[0]).toBeLessThanOrEqual(T + 1500)
    every30(at)
  })

  it.each([1, 2, 3])('CSV：第 %i 次重試時後端說過期了，畫面換掉、不再讀', async (retry) => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w, (n) => {
      if (n === retry + 1) csvGone(w)
      return json({ export: w.get(), suppressed_since: 3 })
    })
    await until(T + 10 * MIN)
    expect(at).toHaveLength(retry + 1)
    seesCsvExpired()
  })
})

describe('讀失敗：畫面照舊、不跳錯，也算一次', () => {
  const fails: [string, () => Response | Promise<Response>][] = [
    ['斷線', offline],
    ['500', () => problem(500, 'INTERNAL_ERROR')],
    ['逾時', hang],
  ]
  it.each(fails)('%s：總共 4 次，之後不讀', async (_, make) => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w, make)
    await until(T + 15 * MIN)
    expect(at).toHaveLength(4)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.body.textContent).not.toMatch(/沒有更新到|暫時讀不到|暫時連不上|連不上伺服器|無法回應/)
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(document.body.textContent).toContain('可以使用')
  })

  it('斷線、500 之後第 3 次讀到已過期：照樣換', async () => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w, (n) => {
      if (n === 1) return offline()
      if (n === 2) return problem(500, 'INTERNAL_ERROR')
      csvGone(w)
      return json({ export: w.get(), suppressed_since: 3 })
    })
    await until(T + 10 * MIN)
    expect(at).toHaveLength(3)
    seesCsvExpired()
  })
})

describe('接著到：各算各的期限與次數', () => {
  const two = () => csvAt(T, { expires_at: iso(T + 30 * SEC) })

  it('CSV 到期讀一次換 CSV，名單到期再讀一次換名單', async () => {
    const w = await start({ exports: [two()] })
    const at = serve(w)
    csvGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesCsvExpired()
    await until(T + 29 * SEC)
    listGone(w)
    expect(at).toHaveLength(1)
    await until(T + 33 * SEC)
    expect(at).toHaveLength(2)
    seesListExpired()
  })

  it('CSV 用掉 3 次讀取後換成名單期限：名單重新算，4 次', async () => {
    const w = await start({ exports: [csvAt(T, { expires_at: iso(T + 5 * MIN) })] })
    const at = serve(w, (n) => {
      if (n === 3) csvGone(w)
      return json({ export: w.get(), suppressed_since: 3 })
    })
    await until(T + 4 * MIN)
    expect(at).toHaveLength(3)
    seesCsvExpired()
    await until(T + 20 * MIN)
    expect(at).toHaveLength(7)
    expect(at[3]).toBeGreaterThanOrEqual(T + 5 * MIN + SEC)
    expect(at[3]).toBeLessThanOrEqual(T + 5 * MIN + 1500)
    every30(at.slice(3))
  })

  it('打開時 CSV 已過期：直接排名單期限', async () => {
    const w = await start({ exports: [listAt(T)] })
    const at = serve(w)
    listGone(w)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    seesListExpired()
  })
})

describe('CSV 的次數用完：改排名單期限', () => {
  const T2 = T + 5 * MIN
  const make = () => csvAt(T, { expires_at: iso(T2) })
  const usable = (w: Parameters<typeof serve>[0]) => () => json({ export: w.get(), suppressed_since: 3 })

  it.each(['一直說可以用', '一直斷線'])('後端%s：名單期限到了再讀，讀到到期就換', async (kind) => {
    const w = await start({ exports: [make()] })
    let broken = kind === '一直斷線'
    const at = serve(w, () => (broken ? offline() : usable(w)()))
    await until(T2 - SEC)
    expect(at).toHaveLength(4)
    listGone(w)
    broken = false
    await until(T2 + 2 * SEC)
    expect(at).toHaveLength(5)
    expect(at[4]).toBeGreaterThanOrEqual(T2 + SEC)
    expect(at[4]).toBeLessThanOrEqual(T2 + 1500)
    seesListExpired()
    await until(T2 + 5 * MIN)
    expect(at).toHaveLength(5)
  })

  it.each(['一直說可以用', '一直斷線'])('後端%s到名單期限之後：名單也讀 4 次就停', async (kind) => {
    const w = await start({ exports: [make()] })
    const at = serve(w, () => (kind === '一直斷線' ? offline() : usable(w)()))
    await until(T2 + 10 * MIN)
    expect(at).toHaveLength(8)
    expect(at[4]).toBeGreaterThanOrEqual(T2 + SEC)
    expect(at[4]).toBeLessThanOrEqual(T2 + 1500)
    every30(at.slice(0, 4))
    every30(at.slice(4))
  })
})

describe('分頁在背景', () => {
  it.each(WHO)('%s：背景不讀；到期後回來馬上讀', async (_, make, gone, sees) => {
    const w = await start({ exports: [make()] })
    const at = serve(w)
    await until(T - 30 * SEC)
    await visibility('hidden')
    gone(w)
    await until(T + 10 * MIN)
    expect(at).toHaveLength(0)
    await visibility('visible')
    await advance(500)
    expect(at).toHaveLength(1)
    sees()
  })

  it.each(WHO)('%s：到期前回來不讀，時間到才讀', async (_, make, gone, sees) => {
    const w = await start({ exports: [make()] })
    const at = serve(w)
    gone(w)
    await visibility('hidden')
    await until(T - 20 * SEC)
    await visibility('visible')
    await until(T - SEC)
    expect(at).toHaveLength(0)
    await until(T + 2 * SEC)
    expect(at).toHaveLength(1)
    sees()
  })

  it('兩個期限都過了才回來：只讀一次，兩個一起換', async () => {
    const w = await start({ exports: [csvAt(T, { expires_at: iso(T + 30 * SEC) })] })
    const at = serve(w)
    await visibility('hidden')
    listGone(w)
    await until(T + 10 * MIN)
    await visibility('visible')
    await advance(500)
    expect(at).toHaveLength(1)
    seesListExpired()
    await until(T + 15 * MIN)
    expect(at).toHaveLength(1)
  })

  it('重試中切到背景很久，回來馬上讀，不是再等 30 秒', async () => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w)
    await until(T + 2 * SEC)
    await visibility('hidden')
    await until(T + 5 * MIN)
    expect(at).toHaveLength(1)
    await visibility('visible')
    await advance(500)
    expect(at).toHaveLength(2)
  })

  it('上一次讀取在到期前、不到 30 秒（打開那次）：回來照樣馬上讀', async () => {
    const due = NOW + 10 * SEC
    const w = await start({ exports: [csvAt(due)] })
    const at = serve(w)
    await until(NOW + 5 * SEC)
    await visibility('hidden')
    csvGone(w)
    await until(NOW + 20 * SEC)
    expect(at).toHaveLength(0)
    await visibility('visible')
    await advance(500)
    expect(at).toHaveLength(1)
    seesCsvExpired()
  })

  it('到期後讀過、不到 30 秒就回來：不馬上讀，之後照讀', async () => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w)
    await until(T + 2 * SEC)
    await visibility('hidden')
    await until(T + 10 * SEC)
    await visibility('visible')
    await advance(2 * SEC)
    expect(at).toHaveLength(1)
    await until(T + 42 * SEC)
    expect(at).toHaveLength(2)
    expect(at[1] - at[0]).toBeGreaterThanOrEqual(30 * SEC)
  })

  it('來回切換不算次數，也不多讀：總共還是 4 次，用完再切也不讀', async () => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w)
    for (let t = T - 40 * SEC; t <= T + 3 * MIN; t += 10 * SEC) {
      await until(t)
      await visibility('hidden')
      await advance(SEC)
      await visibility('visible')
    }
    await until(T + 5 * MIN)
    expect(at).toHaveLength(4)
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(30 * SEC)
    await visibility('hidden')
    await until(T + 20 * MIN)
    await visibility('visible')
    await advance(MIN)
    expect(at).toHaveLength(4)
  })
})

describe('很久以後才到期', () => {
  /** 排出去的計時器一次最長 24 小時 */
  async function watchingTimers(run: (longest: () => number) => Promise<void>) {
    const spy = vi.spyOn(window, 'setTimeout')
    try {
      await run(() => Math.max(0, ...spy.mock.calls.map((c) => Number(c[1] ?? 0))))
    } finally {
      // 要在換回真時鐘之前還原
      spy.mockRestore()
    }
  }

  it('3 天後：分段等，到期才讀一次', async () => {
    await watchingTimers(async (longest) => {
      const due = NOW + 3 * DAY
      const w = open({ exports: [csvAt(due)] })
      await ready()
      vi.setTimerTickMode('manual')
      const at = serve(w)
      csvGone(w)
      await jump(due - MIN)
      expect(at).toHaveLength(0)
      await until(due + 2 * SEC)
      expect(at).toHaveLength(1)
      expect(at[0]).toBeGreaterThanOrEqual(due + SEC)
      expect(longest()).toBeLessThanOrEqual(DAY)
      seesCsvExpired()
    })
  })

  it('40 天後（超過 setTimeout 的上限）：不會馬上讀，到期才讀', async () => {
    const due = NOW + 40 * DAY
    const w = await start({ exports: [listAt(due)] })
    const at = serve(w)
    listGone(w)
    await until(NOW + HOUR)
    expect(at).toHaveLength(0)
    await jump(due - MIN)
    expect(at).toHaveLength(0)
    await until(due + 2 * SEC)
    expect(at).toHaveLength(1)
    seesListExpired()
  })
})

describe('不用排的狀態、離開頁面、清單頁', () => {
  it.each([
    ['名單已到期', () => expired()],
    ['沒有做成', () => failed('QUERY_TIMEOUT')],
  ])('%s：打開後不重讀', async (_, make) => {
    const w = open({ exports: [make()], events: [] })
    await screen.findByRole('heading', { level: 1 })
    await advance(SEC)
    vi.setTimerTickMode('manual')
    const n = reads(w)
    await jump(NOW + 2 * DAY)
    expect(reads(w)).toBe(n)
  })

  async function leave() {
    await act(async () => {
      window.history.pushState(null, '', '/account/password')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await advance(SEC)
  }

  it.each([
    ['到期前', T - 10 * SEC, 0],
    ['重試中', T + 2 * SEC, 1],
  ])('%s離開頁面：之後不再讀', async (_, when, sofar) => {
    const w = await start({ exports: [csvAt(T)] })
    const at = serve(w)
    await until(when)
    expect(at).toHaveLength(sofar)
    await leave()
    await until(T + 10 * MIN)
    expect(at).toHaveLength(sofar)
  })

  it('清單頁不自己換', async () => {
    const w = open({ path: '/exports', exports: [exp({ csv_expires_at: iso(T) })] })
    await screen.findByRole('table')
    await advance(SEC)
    vi.setTimerTickMode('manual')
    const n = w.count('GET', EXPORTS)
    csvGone(w)
    await until(T + 5 * MIN)
    expect(w.count('GET', EXPORTS)).toBe(n)
    expect(w.count('GET', ONE)).toBe(0)
  })

  it.each([
    ['CSV', () => csvAt(NOW - 10 * SEC)],
    ['名單', () => listAt(NOW - 10 * SEC)],
  ])('瀏覽器時鐘較快（打開時 %s 已過期限，後端說可以用）：30 秒內不讀，之後最多自動讀 4 次', async (_, make) => {
    const at: number[] = []
    open({
      exports: [make()],
      before: (w) => {
        w.on('GET', ONE, () => {
          at.push(Date.now())
          return json({ export: w.get(), suppressed_since: 3 })
        })
      },
    })
    await ready()
    vi.setTimerTickMode('manual')
    expect(at).toHaveLength(1)
    await until(at[0] + 29 * SEC)
    expect(at).toHaveLength(1)
    await until(NOW + 10 * MIN)
    // 打開那一次（不算）＋ 4 次
    expect(at).toHaveLength(5)
    every30(at)
  })
})
