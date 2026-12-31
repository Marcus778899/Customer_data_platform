// @vitest-environment jsdom
/** 「載入更早紀錄」：重複、連按、載入中重新整理、舊回應晚到、失敗後重試與重新整理。回應何時回來由測試決定。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { resetEnv, teardown, userEvent } from '../trace-branch-ui/fixtures'
import { deferred, json, problem, type Deferred } from '../journey-customer-ui/fixtures'
import { DELIVERIES, open, openDetail, q3Strong, record, rowCount, rows, scene, sendStep, settle, stepList } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const at = (n: number) => `2026-10-18T0${n}:00:00Z`
const NAME = (n: number) => `第${n}則`
/** 七則都送出；第一頁帶哪幾則、下一頁的 cursor 由各案例決定 */
const detailWith = (held: number[], next: string | null) =>
  scene({
    steps: [1, 2, 3, 4, 5, 6, 7].map((n) => sendStep(`s${n}`, at(n), NAME(n))),
    records: held.map((n) => ({ of: `s${n}`, at: at(n) })),
    next,
  }).detail
/** 紀錄的 trace_seq：第 n 則在 src 之後第 n 步 */
const rec = (n: number) => record(n + 1, NAME(n), { at: at(n) })
const page = (ns: number[], next: string | null) => json({ items: ns.map(rec), next_cursor: next })

const more = () => userEvent.click(screen.getByRole('button', { name: '載入更早紀錄' }))
const refresh = () => userEvent.click(screen.getByRole('button', { name: '重新整理' }))
const failTitle = () => screen.queryByText('載入更早紀錄失敗')
const table = () => screen.getByRole('table').textContent!
const cursors = (api: ReturnType<typeof openDetail>) =>
  api.count('GET', DELIVERIES).map((c) => new URLSearchParams(c.search).get('cursor'))

describe('重複的紀錄', () => {
  it('下一頁帶回手上已有的、之後的頁帶回載過的：只算一次', async () => {
    const api = await open(detailWith([7, 6], 'c1'), {
      [`GET ${DELIVERIES}`]: (c) => (c.search.includes('c1') ? page([6, 5], 'c2') : page([5, 4], null)),
    })
    await more()
    await rows(3)
    expect(q3Strong()).toBe('有。')
    await more()
    await rows(4)
    for (const n of [4, 5, 6, 7]) expect(table().split(NAME(n)), NAME(n)).toHaveLength(2)
    expect(document.body.textContent).toContain('已知 4 則已送出。')
    expect(cursors(api)).toEqual(['c1', 'c2'])
  })
})

describe('載入中', () => {
  it('連按不重複送；回來後可以繼續載下一頁', async () => {
    const first = deferred<Response>()
    const api = await open(detailWith([7], 'c1'), {
      [`GET ${DELIVERIES}`]: (c) => (c.search.includes('c1') ? first.promise : page([5], null)),
    })
    await more()
    const busy = screen.getByRole('button', { name: '載入中…' })
    await userEvent.click(busy)
    await userEvent.click(busy)
    expect(cursors(api)).toEqual(['c1'])
    first.resolve(page([6], 'c2'))
    await rows(2)
    await more()
    await rows(3)
    expect(cursors(api)).toEqual(['c1', 'c2'])
  })
})

describe('載入中按重新整理，舊回應晚到', () => {
  /** 重新整理後多了第 7 則，第一頁與 cursor 都換新 */
  async function start() {
    let loads = 0
    const old: Deferred<Response> = deferred<Response>()
    const api = openDetail(
      () => (++loads === 1 ? detailWith([6], 'c1') : detailWith([7, 6], 'c2')),
      { [`GET ${DELIVERIES}`]: (c) => (c.search.includes('c1') ? old.promise : page([5], 'c3')) },
    )
    await stepList()
    await more()
    await refresh()
    await rows(2)
    return { api, old }
  }

  it('新資料的按鈕馬上可以按；舊的成功回應不蓋掉新載入的列', async () => {
    const { api, old } = await start()
    expect(screen.queryByRole('button', { name: '載入中…' })).toBeNull()
    await more()
    await rows(3)
    old.resolve(page([4], null))
    await settle()
    expect(rowCount()).toBe(3)
    expect(table()).toContain(NAME(5))
    expect(table()).not.toContain(NAME(4))
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
    expect(cursors(api)).toEqual(['c1', 'c2'])
  })

  it('舊回應到了以後沒有作用：列數不變、下一次用新的 cursor', async () => {
    const { api, old } = await start()
    old.resolve(page([4], null))
    await settle()
    expect(rowCount()).toBe(2)
    await more()
    await rows(3)
    expect(cursors(api)).toEqual(['c1', 'c2'])
  })

  it('舊的失敗回應不跳錯誤框', async () => {
    const { old } = await start()
    old.resolve(problem(500, 'INTERNAL_ERROR'))
    await settle()
    expect(failTitle()).toBeNull()
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
  })

  it('舊回應在新的那次載入途中到達：新的仍在載入中，回來後照常併入', async () => {
    let loads = 0
    const old = deferred<Response>()
    const fresh = deferred<Response>()
    const api = openDetail(
      () => (++loads === 1 ? detailWith([6], 'c1') : detailWith([7, 6], 'c2')),
      { [`GET ${DELIVERIES}`]: (c) => (c.search.includes('c1') ? old.promise : fresh.promise) },
    )
    await stepList()
    await more()
    await refresh()
    await rows(2)
    await more()
    old.resolve(page([4], null))
    await settle()
    expect(screen.getByRole('button', { name: '載入中…' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: '載入中…' }))
    expect(cursors(api)).toEqual(['c1', 'c2'])
    fresh.resolve(page([5], null))
    await rows(3)
    expect(table()).not.toContain(NAME(4))
  })
})

describe('載入失敗之後', () => {
  async function fail(second: () => Response) {
    let calls = 0
    const api = await open(detailWith([7], 'c1'), {
      [`GET ${DELIVERIES}`]: () => (++calls === 1 ? problem(500, 'INTERNAL_ERROR') : second()),
    })
    await more()
    await screen.findByText('載入更早紀錄失敗')
    return api
  }

  it('重試成功：同一個 cursor、錯誤清掉', async () => {
    const api = await fail(() => page([6], null))
    await userEvent.click(screen.getByRole('button', { name: '重試' }))
    await rows(2)
    expect(failTitle()).toBeNull()
    expect(cursors(api)).toEqual(['c1', 'c1'])
  })

  it('重試又失敗：錯誤框留著、可以再試', async () => {
    const api = await fail(() => problem(500, 'INTERNAL_ERROR'))
    await userEvent.click(screen.getByRole('button', { name: '重試' }))
    await waitFor(() => expect(cursors(api)).toHaveLength(2))
    await screen.findByText('載入更早紀錄失敗')
    expect(screen.getByRole('button', { name: '重試' })).toBeTruthy()
  })

  it('重新整理：錯誤框消失、按鈕回來', async () => {
    await fail(() => page([6], null))
    await refresh()
    await waitFor(() => expect(failTitle()).toBeNull())
    expect(screen.getByRole('button', { name: '載入更早紀錄' })).toBeTruthy()
    await more()
    await rows(2)
  })
})
