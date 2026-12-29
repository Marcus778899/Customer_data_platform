// 下載、放、收回的組合表：逐列（export-ui.ruling.md §2、export-ui-cases.md §3）
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../src/api/client'
import type { ExportEvent, ExportList, ExportShare, OutboundReader } from '../../../src/api/types'
import {
  accountState, canShareAgain, columnSummary, judgeAfter, judgeBefore, judgeFailure, noAccountText, noIdentifierText, timeLeft,
  type Probe,
} from '../../../src/pages/exports/model'

const err = (status: number, code: string | null = null) => new ApiError(status, code, null)
const E = {
  e401: err(401, 'UNAUTHENTICATED'), e403: err(403, 'FORBIDDEN'), csrf: err(403, 'CSRF_INVALID'), e404: err(404, 'EXPORT_NOT_FOUND'),
  e500: err(500), off: err(0),
}
const ME = 'me'
const ev = (id: string, over: Partial<ExportEvent> = {}): ExportEvent =>
  ({ event_id: id, at: '2026-12-28T00:00:00Z', action: 'DOWNLOADED', reader: null, actor: { user_id: ME, display_name: '我' }, ...over })

type V = ApiError | 'ready' | 'expired' | 'csv' | 'preparing' | 'failed'
function probe(view: V, events: ApiError | ExportEvent[] = [ev('old')]): Probe {
  const status = view === 'expired' ? 'EXPIRED' : view === 'preparing' ? 'PREPARING' : view === 'failed' ? 'FAILED' : 'READY'
  return {
    view: view instanceof ApiError
      ? { error: view }
      : { ok: { export: { status, csv_available: view === 'ready' } as ExportList, suppressed_since: 0 } },
    events: events instanceof ApiError ? { error: events } : { ok: { items: events, next_cursor: null } },
  }
}

describe('① 還沒交給瀏覽器', () => {
  it.each<[string, Probe, string]>([
    ['都讀得到、能下載', probe('ready'), 'handover'],
    ['這一份 401', probe(E.e401), 'login'],
    ['紀錄 401', probe('ready', E.e401), 'login'],
    ['401 優先於 403', probe(E.e403, E.e401), 'login'],
    ['403', probe(E.e403), 'forbidden'],
    ['403 CSRF 不算角色變更', probe(E.csrf), 'retry'],
    ['到期', probe('expired'), 'expired'],
    ['CSV 過期', probe('csv'), 'csvExpired'],
    ['404', probe(E.e404), 'unusable'],
    ['PREPARING', probe('preparing'), 'unusable'],
    ['FAILED', probe('failed'), 'unusable'],
    ['500', probe(E.e500), 'retry'],
    ['紀錄斷線', probe('ready', E.off), 'retry'],
  ])('%s', (_, p, kind) => expect(judgeBefore(p).kind).toBe(kind))

  it('交出去前記下已有的紀錄', () => {
    const r = judgeBefore(probe('ready', [ev('a'), ev('b')]))
    expect(r.kind === 'handover' && [...r.known]).toEqual(['a', 'b'])
  })
})

describe('④ 時間到了重做一次', () => {
  const known = new Set(['old'])
  const fresh = [ev('new'), ev('old')]
  it.each<[string, Probe, string]>([
    ['新紀錄優先於 401', probe(E.e401, fresh), 'started'],
    ['新紀錄優先於到期', probe('expired', fresh), 'started'],
    ['別人的不算', probe('ready', [ev('n', { actor: { user_id: 'x', display_name: 'x' } })]), 'waiting'],
    ['不是下載的不算', probe('ready', [ev('n', { action: 'SHARED' })]), 'waiting'],
    ['401 優先於 403', probe(E.e403, E.e401), 'login'],
    ['403 優先於到期', probe('expired', E.e403), 'forbidden'],
    ['到期優先於紀錄讀不到', probe('expired', E.e500), 'gone'],
    ['CSV 過期優先於紀錄讀不到', probe('csv', E.e500), 'csvGone'],
    ['這一份 404', probe(E.e404), 'unread'],
    ['紀錄讀不到', probe('ready', E.off), 'unread'],
    ['PREPARING', probe('preparing'), 'unread'],
    ['FAILED', probe('failed'), 'unread'],
    ['能下載、沒有新紀錄', probe('ready'), 'waiting'],
  ])('%s', (_, p, kind) => expect(judgeAfter(p, known, ME).kind).toBe(kind))
})

describe('放、收回送出失敗', () => {
  it.each<[string, ApiError, boolean, string]>([
    ['第一次 401', E.e401, false, 'redirect'],
    ['送過之後 401', E.e401, true, 'login'],
    ['403', E.e403, false, 'forbidden'],
    ['帳號找不到', err(404, 'OUTBOUND_READER_NOT_FOUND'), false, 'noReader'],
    ['帳號已撤銷', err(409, 'OUTBOUND_READER_REVOKED'), false, 'revoked'],
    ['名單到期', err(409, 'EXPORT_EXPIRED'), false, 'expired'],
    ['名單沒做好', err(409, 'EXPORT_NOT_READY'), false, 'unusable'],
    ['名單找不到', E.e404, false, 'unusable'],
    ['500', E.e500, false, 'unsure'],
    ['斷線', E.off, true, 'unsure'],
    ['其他', err(400), false, 'rejected'],
  ])('%s', (_, e, unsure, kind) => expect(judgeFailure(e, unsure)).toBe(kind))
})

describe('帳號狀態', () => {
  const who = { user_id: 'u', display_name: 'u' }
  const share = (status: ExportShare['status']): ExportShare => ({ name: 'a', status, shared_by: who, shared_at: '' })
  const active: OutboundReader = { name: 'a', status: 'ACTIVE' }
  const revoked: OutboundReader = { name: 'a', status: 'REVOKED' }

  it.each<[string, OutboundReader, ExportShare[], string]>([
    ['沒放過', active, [], 'free'],
    ['放過', active, [share('ACTIVE')], 'shared'],
    ['同名新帳號', active, [share('MISSING')], 'sameName'],
    ['撤銷', revoked, [share('ACTIVE')], 'revoked'],
  ])('%s', (_, r, shares, state) => expect(accountState(r, shares)).toBe(state))

  it('沒有可選帳號的三種說明', () => {
    expect(noAccountText([], [])).toContain('還沒有任何對方的帳號')
    expect(noAccountText([revoked], [])).toContain('沒有可以用的帳號')
    expect(noAccountText([active], [share('ACTIVE')])).toContain('都已經放過')
    expect(noAccountText([active], [])).toBeNull()
  })

  it('只有同名而且可用的新帳號能重新放', () => {
    expect(canShareAgain(share('MISSING'), [active])).toBe(true)
    expect(canShareAgain(share('MISSING'), [revoked])).toBe(false)
    expect(canShareAgain(share('MISSING'), [])).toBe(false)
    expect(canShareAgain(share('ACTIVE'), [active])).toBe(false)
  })
})

describe('顯示', () => {
  const col = (kind: 'IDENTIFIER' | 'ATTRIBUTE', header: string) =>
    ({ kind, header, key: header, field_id: null, data_type: null, sensitivity: null })

  it('沒有聯絡方式的說法：中英之間空格', () => {
    expect(noIdentifierText([col('IDENTIFIER', 'Email')])).toBe('沒有 Email 的，不放')
    expect(noIdentifierText([col('IDENTIFIER', '手機')])).toBe('沒有手機的，不放')
    expect(noIdentifierText([col('IDENTIFIER', '裝置 ID')])).toBe('沒有裝置 ID 的，不放')
    expect(noIdentifierText([col('IDENTIFIER', 'Email'), col('IDENTIFIER', '手機')])).toBe('Email、手機都沒有的，不放')
  })

  it('欄位太多只寫個數', () => {
    const many = [col('IDENTIFIER', '手機'), ...Array.from({ length: 14 }, (_, i) => col('ATTRIBUTE', `欄${i}`))]
    expect(columnSummary(many)).toBe('手機，另外 14 個欄位')
  })

  it('剩下多久：一個月以上只寫天數', () => {
    const now = Date.parse('2026-12-28T00:00:00Z')
    expect(timeLeft('2027-01-03T23:00:00Z', now)).toBe('還有 6 天 23 小時')
    expect(timeLeft('2027-06-25T05:00:00Z', now)).toBe('還有 179 天')
    expect(timeLeft('2026-12-27T00:00:00Z', now)).toBe('還有不到 1 分鐘')
  })
})
