// @vitest-environment jsdom
/**
 * backlog-ui-fix：旅程列表每個檢視都有「審核」欄（#312 F-62；docs/ui/backlog-ui.md「審核欄」）。
 * 欄序：名稱、狀態、版本、審核、最後更新、最近發佈。N＝latest_version＋1（null 視為 0）。
 */
import { cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { backend, gotoNav, journeySummary, json, page, params, resetEnv, start, teardown } from '../journey-customer-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const REVIEW = { review_id: 'R-1', status: 'PENDING', submitted_by: { user_id: 'u1', display_name: '陳小美' }, submitted_at: '2026-11-07T02:00:00Z', decided_by: null, decided_at: null, reason: null }
const ITEMS = [
  journeySummary({ journey_id: 'j1', name: '審核中旅程', latest_version: 3, has_draft: true, review_status: 'PENDING', latest_review: REVIEW }),
  journeySummary({ journey_id: 'j2', name: '退回旅程', latest_version: 7, has_draft: true, review_status: 'REJECTED', latest_review: { ...REVIEW, status: 'REJECTED' } }),
  journeySummary({ journey_id: 'j3', name: '未送審旅程', status: 'DRAFT', latest_version: null, published_at: null, has_draft: true }),
  journeySummary({ journey_id: 'j4', name: '無草稿旅程', latest_version: 2, has_draft: false }),
]

async function openList(items: unknown[] = ITEMS) {
  const api = backend({ 'GET /api/v1/journeys': () => json(page(items)) })
  start('/')
  await gotoNav('旅程')
  const table = await screen.findByRole('table')
  await screen.findByRole('link', { name: '審核中旅程' })
  return { api, table }
}
const row = (table: HTMLElement, name: string) => within(table).getByRole('link', { name }).closest('tr') as HTMLTableRowElement
const headers = (table: HTMLElement) => within(table).getAllByRole('columnheader').map((h) => h.textContent?.trim())

describe('旅程列表：審核欄', () => {
  it('「全部」檢視欄序＝名稱、狀態、版本、審核、最後更新、最近發佈；表格帶 class jlist（表頭不斷字樣式掛在這）', async () => {
    const { table } = await openList()
    expect(headers(table)).toEqual(['名稱', '狀態', '版本', '審核', '最後更新', '最近發佈'])
    expect(table.classList.contains('jlist')).toBe(true)
  })

  it('審核中：「審核中」徽章＋灰字「草稿 vN」（N＝latest_version＋1），審核欄是第 4 格', async () => {
    const { table } = await openList()
    const cell = row(table, '審核中旅程').cells[3]
    expect(cell.textContent).toContain('審核中')
    expect(cell.textContent).toContain('草稿 v4')
    expect(cell.querySelector('.rv-cell')).not.toBeNull()
  })

  it('已退回：「已退回」＋「草稿 v8」', async () => {
    const { table } = await openList()
    const cell = row(table, '退回旅程').cells[3]
    expect(cell.textContent).toContain('已退回')
    expect(cell.textContent).toContain('草稿 v8')
  })

  it('有草稿但沒送審：灰字「未送審」＋「草稿 v1」（latest_version null 視為 0），不是徽章', async () => {
    const { table } = await openList()
    const cell = row(table, '未送審旅程').cells[3]
    expect(cell.textContent).toContain('未送審')
    expect(cell.textContent).toContain('草稿 v1')
    expect(cell.querySelector('.badge')).toBeNull()
  })

  it('沒有草稿：顯示「—」（aria-hidden），讀屏文字「沒有草稿」；該格 class rv-none', async () => {
    const { table } = await openList()
    const cell = row(table, '無草稿旅程').cells[3]
    expect(cell.classList.contains('rv-none')).toBe(true)
    expect(cell.querySelector('[aria-hidden="true"]')?.textContent).toBe('—')
    expect(cell.textContent).toContain('沒有草稿')
    expect(cell.textContent).not.toContain('草稿 v')
    expect(cell.textContent).not.toMatch(/審核中|已退回|未送審/)
  })

  it('其他檢視（已停止）同樣有審核欄', async () => {
    const api = backend({
      'GET /api/v1/journeys': (c) =>
        json(page(params(c).get('status') === 'ABORTED' ? [journeySummary({ journey_id: 'j9', name: '舊版歡迎信', status: 'ABORTED', latest_version: 5 })] : ITEMS)),
    })
    start('/')
    await gotoNav('旅程')
    await screen.findByRole('link', { name: '審核中旅程' })
    await userEvent.click(screen.getByRole('button', { name: /^已停止/ }))
    await screen.findByRole('link', { name: '舊版歡迎信' })
    expect(headers(screen.getByRole('table'))).toContain('審核')
    expect(api.calls.some((c) => params(c).get('status') === 'ABORTED')).toBe(true)
  })

  it('待審核檢視保留送審者欄並同時有審核欄', async () => {
    backend({
      'GET /api/v1/journeys': (c) => json(page(params(c).get('review_status') === 'PENDING' ? [ITEMS[0]] : ITEMS)),
    })
    start('/')
    await gotoNav('旅程')
    await screen.findByRole('link', { name: '審核中旅程' })
    await userEvent.click(screen.getByRole('button', { name: /^待審核/ }))
    await waitForTable()
    const heads = headers(screen.getByRole('table'))
    expect(heads).toContain('審核')
    expect(heads.some((h) => h?.includes('送審者與等待時間'))).toBe(true)
    expect(heads.indexOf('審核')).toBe(3)
  })
})

async function waitForTable() {
  await screen.findByRole('table')
  await new Promise((r) => setTimeout(r, 50))
}
