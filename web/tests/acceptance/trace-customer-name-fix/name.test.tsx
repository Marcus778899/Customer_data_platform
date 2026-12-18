// @vitest-environment jsdom
/**
 * trace-customer-name-fix 驗收測試（uat v0.4.0 F-6、R2-2；qa 撰寫，worker 不可改）。
 * 情境：停在發送訊息時旅程被停止（訊息 CANCELLED／JOURNEY_STOPPED），進度已走到旅程結束（COMPLETED），
 *       客戶 Alice 有姓名，但旅程進度頁標頭與副標顯示「未具名客戶」。
 * 依據：journey-engine.md §3 EnrollmentDetail 帶 `profile_name`（客戶目前的 attributes.name，明文才有）與
 *       `profile_identifier`（客戶標示退回順序：姓名 → 識別碼 → 「未具名客戶」）；profiles.md §1 顯示名稱；D-082、D-083。
 * 重現資料取自 docs/uat/v0.4.0.md R2-2：detail 的 trigger_snapshot.profile_snapshot 只含旅程條件引用的屬性（常為 {}）。
 * 取得名稱的請求（detail 本身、GET /profiles/{id}）互相獨立，頁面不可因其中之一缺值或失敗就顯示「未具名客戶」。
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  aborted, completed, delivery, freezeNow, heading, json, mainText, NOW_LATE, NOW_EARLY, norm, openTrace, PID, problem,
  resetEnv, teardown, unfreeze, waiting,
} from '../trace-plain-rewrite/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown(); unfreeze() })

const PROFILE = `/api/v1/profiles/${PID}`
const profile = (over: Record<string, unknown> = {}) => ({
  profile_id: PID, identifiers: [], created_at: '2026-05-03T03:20:00Z', updated_at: '2026-11-01T08:00:00Z',
  attributes: {}, masked_paths: [], as_of: '2026-11-01T08:05:12Z', ...over,
})
const ALICE = () => json(profile({ attributes: { name: 'Alice' } }))

const cancelled = (over: Record<string, unknown> = {}) =>
  delivery(1, { status: 'CANCELLED', delivery_id: null, cancel_reason: 'JOURNEY_STOPPED', ...over })
/** R2-2：進度已走完，訊息被取消 */
const completedCancelled = (over: Record<string, unknown> = {}) => completed({ delivery_history: [cancelled()], ...over })

const crumbs = () => [...screen.getByRole('navigation', { name: '麵包屑' }).querySelectorAll('ol > li')]
async function expectCustomer(text: string) {
  await heading()
  await waitFor(() => expect(norm(crumbs()[1])).toBe(text))
  expect(mainText()).toContain(`客戶：${text}`)
}

describe('F-6：訊息已取消、旅程被停止的進度頁顯示客戶姓名', () => {
  it('detail 帶 profile_name、客戶資料也有姓名：副標與麵包屑是 Alice', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, completedCancelled({ profile_name: 'Alice', profile_identifier: null }))
    await expectCustomer('Alice')
    expect(mainText()).not.toContain('未具名客戶')
  })

  it('detail 帶 profile_name，客戶資料請求失敗（500）：仍是 Alice，不退回「未具名客戶」', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: () => problem(500, 'INTERNAL') }, completedCancelled({ profile_name: 'Alice' }))
    await expectCustomer('Alice')
    expect(mainText()).not.toContain('未具名客戶')
  })

  it('detail 帶 profile_name，客戶資料請求連線失敗：仍是 Alice', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: () => Promise.reject(new TypeError('Failed to fetch')) }, completedCancelled({ profile_name: 'Alice' }))
    await expectCustomer('Alice')
  })

  it('detail 沒帶姓名、客戶資料有 attributes.name：是 Alice（同旅程正常送出的頁面一致）', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, completedCancelled())
    await expectCustomer('Alice')
  })

  it('軌跡 profile_snapshot 只有旅程條件引用的其他屬性（不含 name）：仍顯示 Alice', async () => {
    freezeNow(NOW_LATE)
    const base = completed()
    openTrace(
      { [`GET ${PROFILE}`]: ALICE },
      completedCancelled({
        profile_name: 'Alice',
        trigger_snapshot: { ...base.trigger_snapshot, profile_snapshot: { tier: 'gold' } },
      }),
    )
    await expectCustomer('Alice')
  })

  it('停在發送步驟被中止（ABORTED）且訊息取消：同樣顯示 Alice', async () => {
    freezeNow(NOW_LATE)
    const base = completed()
    openTrace(
      { [`GET ${PROFILE}`]: () => problem(500, 'INTERNAL') },
      aborted({
        profile_name: 'Alice', current_node_id: 'send_1', current_node_type: 'SendMessageNode', current_node_name: '提醒信',
        trace: [base.trace[0], base.trace[1], { ...base.trace[2], exited_at: null, out_port: null }],
        delivery_history: [cancelled()],
      }),
    )
    await expectCustomer('Alice')
  })

  it('姓名沒有明文（profile_name 為 null）但有識別碼：顯示 detail 的 profile_identifier 遮罩值', async () => {
    freezeNow(NOW_LATE)
    openTrace(
      { [`GET ${PROFILE}`]: () => problem(500, 'INTERNAL') },
      completedCancelled({ profile_name: null, profile_identifier: { type: 'EMAIL', value: 'a***@example.com', masked: true } }),
    )
    await expectCustomer('a***@example.com')
  })
})

describe('一般情境不受影響', () => {
  it('正常送出（SENT）：Alice', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, completed({ profile_name: 'Alice' }))
    await expectCustomer('Alice')
  })

  it('等待中：Alice', async () => {
    freezeNow(NOW_EARLY)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, waiting({ profile_name: 'Alice' }))
    await expectCustomer('Alice')
  })

  it('已中止（等待中被停止）：Alice', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, aborted({ profile_name: 'Alice' }))
    await expectCustomer('Alice')
  })

  it('等待中、detail 沒帶姓名而客戶資料有：Alice', async () => {
    freezeNow(NOW_EARLY)
    openTrace({ [`GET ${PROFILE}`]: ALICE }, waiting())
    await expectCustomer('Alice')
  })
})

describe('真的沒有姓名仍顯示「未具名客戶」', () => {
  it('訊息已取消：detail 與客戶資料都沒有姓名、沒有識別碼', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: () => json(profile()) }, completedCancelled({ profile_name: null, profile_identifier: null }))
    await expectCustomer('未具名客戶')
  })

  it('正常送出：detail 與客戶資料都沒有姓名、沒有識別碼', async () => {
    freezeNow(NOW_LATE)
    openTrace({ [`GET ${PROFILE}`]: () => json(profile()) }, completed({ profile_name: null, profile_identifier: null }))
    await expectCustomer('未具名客戶')
  })

  it('姓名在客戶資料被遮罩、無識別碼：不顯示遮罩值，退回「未具名客戶」', async () => {
    freezeNow(NOW_LATE)
    openTrace(
      { [`GET ${PROFILE}`]: () => json(profile({ attributes: { name: '***' }, masked_paths: ['attributes.name'] })) },
      completedCancelled({ profile_name: null, profile_identifier: null }),
    )
    await expectCustomer('未具名客戶')
    expect(mainText()).not.toContain('客戶：***')
  })
})
