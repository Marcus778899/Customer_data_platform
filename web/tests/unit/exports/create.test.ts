/** 建立匯出的純函式（定案 export-create-ui-cases.md）。期望值照定案寫，一列一個測試。 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../src/api/client'
import type { ExportList, FieldDefinition, NewExportBody } from '../../../src/api/types'
import {
  afterCheck, afterClose, afterLogin, afterSend, canResend, compareVersion, consentText, contentKey, dropUnusable, droppedText,
  findMine, flowText, judgeRail, preFailure, runOf, sameExport,
  changedBy, topNotice,
  consentLine, groupFields, inOrder, isAuto, listAnd, NOT_SENT, REMIND,
  type Content, type Flow, type RailInput, type Run, type TextContext, type Why,
} from '../../../src/pages/exports/create'

const err = (status: number, code = 'X') => new ApiError(status, code, status ? 'REQ-1' : null)
const OFFLINE = err(0, 'NETWORK')
const E500 = err(500, 'INTERNAL')
const E401 = err(401, 'UNAUTHENTICATED')
const E403 = err(403, 'FORBIDDEN')

const counts = { members: 100, exported: 90 }
const rail = (over: Partial<RailInput>) => judgeRail({ rereadFailed: false, waiting: false, checked: true, counts, ...over })

describe('定案 1.2：能不能按', () => {
  it.each<[string, Partial<RailInput>, string, boolean]>([
    ['預覽 403 排最前', { previewError: E403, rereadFailed: true }, 'role', false],
    ['換版讀不到', { rereadFailed: true, waiting: true }, 'rereadFailed', false],
    ['還在算', { waiting: true }, 'wait', false],
    ['逾時、有勾', { previewError: err(503, 'AUDIENCE_QUERY_TIMEOUT') }, 'tooSlow', true],
    ['逾時、沒勾', { previewError: err(503, 'AUDIENCE_QUERY_TIMEOUT'), checked: false }, 'tooSlow', false],
    ['其他 503 不是逾時', { previewError: err(503, 'UNAVAILABLE') }, 'failed', false],
    ['500', { previewError: E500 }, 'failed', false],
    ['斷線', { previewError: OFFLINE }, 'failed', false],
    ['受眾沒人', { counts: { members: 0, exported: 0 }, checked: false }, 'nobody', false],
    ['沒勾', { checked: false }, 'none', false],
    ['勾了卻 0 人', { counts: { members: 9, exported: 0 } }, 'empty', false],
    ['可以匯出', {}, 'ready', true],
  ])('%s', (_, input, kind, enabled) => {
    expect(rail(input)).toMatchObject({ kind, enabled })
  })

  it('再送一次只在可以匯出或逾時有勾時能按', () => {
    expect(canResend(rail({}))).toBe(true)
    expect(canResend(rail({ previewError: err(503, 'AUDIENCE_QUERY_TIMEOUT') }))).toBe(true)
    expect(canResend(rail({ waiting: true }))).toBe(false)
  })
})

describe('定案 1.3、1.4', () => {
  it('版本', () => {
    expect([compareVersion(3, 3), compareVersion(4, 3), compareVersion(2, 3)]).toEqual(['same', 'newer', 'older'])
  })
  it.each([
    [0, 90, 0, 'none'],
    [0, 0, 0, 'none'],
    [5, 90, 0, 'some'],
    [90, 90, 0, 'noRule'],
    [90, 90, 2, 'all'],
    [90, 90, null, 'all'],
    [90, 90, 'failed', 'allUnread'],
  ] as const)('不知道 %s／%s，退訂欄位 %s → %s', (unknown, exported, rules, kind) => {
    expect(consentText(unknown, exported, rules)).toBe(kind)
  })
})

const field = (id: string, sensitivity: FieldDefinition['sensitivity']) =>
  ({ field_id: id, display_name: `名${id}`, sensitivity }) as FieldDefinition

describe('欄位重讀：不能匯出的取消並點名', () => {
  it('高度敏感、停用各自寫；留下的不動', () => {
    const { keep, dropped } = dropUnusable(['a', 'b', 'c'], [field('a', 'PII'), field('b', 'RESTRICTED')], new Map([['c', '名c']]))
    expect(keep).toEqual(['a'])
    expect(droppedText(dropped!)).toBe('「名b」剛被改成高度敏感，不能匯出，「名c」剛被停用，不能再附上，已經幫你取消。其他勾選都還在。')
  })
  it('都還在就沒事', () => {
    expect(dropUnusable(['a'], [field('a', 'PUBLIC')], new Map()).dropped).toBeNull()
  })
})

const body: NewExportBody = { segment_id: 's', segment_version: 3, identifiers: ['EMAIL', 'PHONE'], attributes: ['a', 'b'] }
const made = (id: string, over: Partial<NewExportBody> = {}, by = 'me') => {
  const b = { ...body, ...over }
  return {
    export_id: id,
    segment_id: b.segment_id,
    segment_version: b.segment_version,
    created_by: { user_id: by, display_name: '' },
    columns: [
      ...b.identifiers.map((key) => ({ kind: 'IDENTIFIER', key })),
      ...b.attributes.map((field_id) => ({ kind: 'ATTRIBUTE', field_id })),
    ],
  } as ExportList
}
const run: Run = { known: new Set(['old']), sent: [body] }

describe('定案第 4 節：是不是先前送出的那一份', () => {
  it('順序不同也算同一份', () => {
    expect(sameExport(made('n', { identifiers: ['PHONE', 'EMAIL'], attributes: ['b', 'a'] }), run, 'me')).toBe(true)
  })
  it.each([
    ['別人建的', made('n', {}, 'other')],
    ['送出前就有', made('old')],
    ['版本不同', made('n', { segment_version: 4 })],
    ['欄位不同', made('n', { attributes: ['a'] })],
    ['別的受眾', made('n', { segment_id: 't' })],
  ])('%s 不算', (_, e) => {
    expect(sameExport(e, run, 'me')).toBe(false)
  })
  it('跟送出過的任何一份相同就算', () => {
    const two = { ...run, sent: [body, { ...body, attributes: [] }] }
    expect(sameExport(made('n', { attributes: [] }), two, 'me')).toBe(true)
  })
  it('清單新到舊：讀到記下的就停；沒讀到就翻下一頁', () => {
    expect(findMine([made('n'), made('old')], run, 'me')).toMatchObject({ done: true, found: { export_id: 'n' } })
    expect(findMine([made('old'), made('n')], run, 'me')).toEqual({ done: true, found: null })
    expect(findMine([made('x', {}, 'other')], run, 'me')).toEqual({ done: false, found: null })
  })
})

const flowOf = (next: ReturnType<typeof afterSend>) => next as Flow
const whyOf = (f: Flow) => (f as { why: Why }).why.kind

describe('定案第 2 節：送出之後', () => {
  const known = new Set(['old'])
  it.each([OFFLINE, E500])('結果不明（%s）記下送出的那一份', (error) => {
    const flow = flowOf(afterSend(null, body, known, error))
    expect(flow).toMatchObject({ step: 'unsure', how: 'sent', run: { sent: [body] } })
    expect(runOf(flow)!.known).toBe(known)
  })
  it('再送又不明：接在同一串後面，known 不換', () => {
    const flow = flowOf(afterSend(run, { ...body, attributes: [] }, new Set(), OFFLINE))
    expect(runOf(flow)!.sent).toHaveLength(2)
    expect(runOf(flow)!.known).toBe(run.known)
  })
  it('第一次送遇到 401 到登入頁；有未確認時留在原頁', () => {
    expect(afterSend(null, body, known, E401)).toBe('login')
    expect(whyOf(flowOf(afterSend(run, body, known, E401)))).toBe('login')
  })
  it.each([
    [E403, 'forbidden'],
    [err(403, 'CSRF_INVALID'), 'rejected'],
    [err(404, 'AUDIENCE_NOT_FOUND'), 'deleted'],
    [err(409, 'AUDIENCE_CONFLICT'), 'conflict'],
    [err(409, 'EXPORT_IN_PROGRESS'), 'inProgress'],
    [err(400, 'VALIDATION_FAILED'), 'invalid'],
    [err(422, 'OTHER'), 'rejected'],
  ])('%s 被擋：第一次是沒開始，有未確認時是被擋', (error, kind) => {
    const first = flowOf(afterSend(null, body, known, error))
    expect([first.step, whyOf(first)]).toEqual(['unstarted', kind])
    const again = flowOf(afterSend(run, body, known, error))
    expect([again.step, whyOf(again), runOf(again)]).toEqual(['blocked', kind, run])
  })
  it.each([
    [OFFLINE, 'offline'],
    [E500, 'server'],
    [E401, 'login'],
    [E403, 'forbidden'],
  ])('先讀已有的失敗（%s）是還沒送出', (error, kind) => {
    const flow = preFailure(error)
    expect([flow.step, whyOf(flow), runOf(flow)]).toEqual(['unstarted', kind, null])
  })
})

describe('查了之後', () => {
  it('查到同內容：過去；不同內容：過去並附註', () => {
    expect(afterCheck(run, body, { found: made('n') }, false)).toEqual({ to: 'export', id: 'n', earlier: false })
    expect(afterCheck(run, { ...body, attributes: [] }, { found: made('n') }, true)).toEqual({ to: 'export', id: 'n', earlier: true })
  })
  it('沒查到：只是查就停在「還沒看到」，再送就接著送', () => {
    expect(afterCheck(run, body, { found: null }, false)).toEqual({ to: 'flow', flow: { step: 'unseen', run } })
    expect(afterCheck(run, body, { found: null }, true)).toEqual({ to: 'send' })
  })
  it.each([
    [E401, 'login'],
    [E403, 'forbidden'],
    [E500, 'check'],
    [OFFLINE, 'check'],
  ])('查不到清單（%s）仍是不確定', (error, how) => {
    expect(afterCheck(run, body, { error }, true)).toMatchObject({ to: 'flow', flow: { step: 'unsure', how, run } })
  })
})

describe('一個出口、重新登入', () => {
  const unsure: Flow = { step: 'unsure', how: 'sent', error: OFFLINE, run }
  it('忙碌中什麼都不變', () => expect(afterClose(unsure, true)).toBeNull())
  it('沒開始關掉就回到原樣；不確定留著', () => {
    expect(afterClose(preFailure(OFFLINE), false)).toEqual({ flow: { step: 'idle' }, deleted: false })
    expect(afterClose(unsure, false)).toEqual({ flow: unsure, deleted: false })
  })
  it('受眾已刪除：關掉後整頁換掉', () => {
    expect(afterClose({ step: 'blocked', why: { kind: 'deleted' }, run }, false)!.deleted).toBe(true)
  })
  it('還登入著：沒開始回到確認，其他接著查', () => {
    expect(afterLogin(preFailure(E401), 'in')).toBe('confirm')
    expect(afterLogin(unsure, 'in')).toBe('check')
    expect(afterLogin(unsure, 'out')).toBe('out')
    expect(afterLogin(unsure, OFFLINE)).toBe('failed')
  })
})

const ctx = (over: Partial<TextContext> = {}): TextContext => ({
  name: '沉睡',
  audience: { version: 4, who: '林佳穎', phase: 'read' },
  fields: { phase: 'read', dropped: null },
  now: contentKey(body),
  ...over,
})
const say = (flow: Flow, c = ctx()) => {
  const s = flowText(flow, c)!
  return s.lead + (s.rest ?? '')
}

describe('定案 2.2、2.3：那一句', () => {
  it.each<[Flow, string]>([
    [preFailure(OFFLINE), '沒有開始製作，現在連不上伺服器。還沒送出，可以再按一次。'],
    [preFailure(E500), '沒有開始製作，伺服器暫時無法回應。還沒送出，可以再按一次。'],
    [preFailure(E401), '沒有開始製作，登入已經過期。'],
    [preFailure(E403), '沒有開始製作，你的角色已經不能匯出名單。請管理員來做。'],
    [{ step: 'unsure', how: 'sent', error: OFFLINE, run }, '連線中斷，不確定有沒有開始製作。先查有沒有，再決定要不要重送。'],
    [{ step: 'unsure', how: 'sent', error: E500, run }, '伺服器暫時無法回應，不確定有沒有開始製作。'],
    [{ step: 'unsure', how: 'check', error: E500, run }, '還是查不到，不確定有沒有開始製作。請稍後再查一次。'],
    [{ step: 'unsure', how: 'login', error: E401, run }, '登入已經過期，不確定有沒有開始製作。'],
    [{ step: 'unsure', how: 'forbidden', error: E403, run }, '你的角色已經不能匯出名單，不確定有沒有開始製作。請管理員到匯出紀錄查。'],
    [{ step: 'unseen', run }, '查過了，還沒看到這次的名單。可以再送一次：會先再查一遍，有就直接帶你過去。'],
    [{ step: 'blocked', why: { kind: 'login' }, run }, '這次沒有開始製作，登入已經過期。'],
    [{ step: 'blocked', why: { kind: 'inProgress' }, run }, '你已經有一份「沉睡」正在製作，這次沒有開始製作。正在做的可能就是先前送出的那一次。'],
    [{ step: 'blocked', why: { kind: 'deleted' }, run }, '這個受眾已經被刪除，這次沒有開始製作。先前送出的那一次可能已經做成，請到匯出紀錄看。'],
    [{ step: 'blocked', why: { kind: 'forbidden' }, run }, '這次沒有開始製作，你的角色已經不能匯出名單。先前送出的那一次，請管理員到匯出紀錄查。'],
  ])('%#', (flow, text) => {
    expect(say(flow)).toBe(text)
  })

  it('改過勾選之後的「還沒看到」', () => {
    expect(say({ step: 'unseen', run }, ctx({ now: 'other' }))).toBe(
      '先前送出的那一份還沒看到。再送一次會先查一遍，有就帶你去看那一份，沒有才照現在的勾選製作。',
    )
  })

  it('409：讀新條件中、讀到、讀不到', () => {
    const flow: Flow = { step: 'unstarted', why: { kind: 'conflict' } }
    const at = (phase: 'reading' | 'failed' | 'read') => say(flow, ctx({ audience: { version: 4, who: '林佳穎', phase } }))
    expect(at('reading')).toBe('還沒有開始製作。「沉睡」剛被改過，正在讀新的條件。')
    expect(at('read')).toBe('還沒有開始製作。「沉睡」剛被林佳穎改過，現在是第 4 版。條件已經換成新的，人數跟著重算，勾選還在，看過再按一次。')
    expect(at('failed')).toBe('還沒有開始製作。「沉睡」剛被改過，但現在讀不到新的條件。')
    expect(say(flow, ctx({ audience: { version: 4, who: '', phase: 'read' } }))).toContain('剛用管理金鑰改過')
  })

  it('400：有未確認的，右欄只說送了沒有；沒有的叫人重新整理', () => {
    const flow: Flow = { step: 'blocked', why: { kind: 'invalid', error: err(400) }, run }
    const right = '這次沒有開始製作。先前送出的那一次還沒看到，再送一次會先查一遍。'
    expect(say(flow, ctx({ fields: { phase: 'read', dropped: { restricted: ['生日'], gone: [] } } }))).toBe(right)
    expect(say(flow, ctx({ fields: { phase: 'failed', dropped: null } }))).toBe(right)
    expect(say({ step: 'unstarted', why: flow.why }, ctx())).toBe('還沒有開始製作。請重新整理再試一次。')
  })

  it('不確定的那幾句都不叫人重新整理', () => {
    const why: Why = { kind: 'rejected', error: err(422) }
    expect(say({ step: 'blocked', why, run })).not.toContain('重新整理')
  })
})

describe('定案 1.2：按不了時寫的那一句', () => {
  it.each<[Partial<RailInput>, string]>([
    [{ waiting: true }, '算好就可以按。'],
    [{ waiting: true, checked: false }, '至少勾一種聯絡方式，才算得出名單有幾人。'],
    [{ previewError: err(503, 'AUDIENCE_QUERY_TIMEOUT'), checked: false }, '至少勾一種聯絡方式才能做。'],
    [{ previewError: E500 }, '算出人數才能匯出。'],
  ])('%#', (input, text) => {
    expect(rail(input).text).toBe(text)
  })
  it.each(['CSRF_INVALID', 'SOMETHING'])('403 %s 不是角色問題，走「算不出來」', (code) => {
    expect(rail({ previewError: err(403, code) })).toMatchObject({ kind: 'failed', text: '算出人數才能匯出。' })
  })
})

describe('畫面順序與確認框的句子', () => {
  it('屬性分組：一般與內部一起，個資、高度敏感各一組', () => {
    const groups = groupFields([field('a', 'PII'), field('b', 'INTERNAL'), field('c', 'RESTRICTED'), field('d', 'PUBLIC')])
    expect(groups.plain.map((f) => f.field_id)).toEqual(['b', 'd'])
    expect(groups.pii.map((f) => f.field_id)).toEqual(['a'])
    expect(groups.restricted.map((f) => f.field_id)).toEqual(['c'])
  })
  it('聯絡方式照畫面順序，不照勾的順序', () => {
    expect(inOrder(new Set(['DEVICE_ID', 'EMAIL', 'PHONE']))).toEqual(['EMAIL', 'PHONE', 'DEVICE_ID'])
  })
  it('個資欄名用頓號與「和」', () => {
    expect([listAnd([]), listAnd(['Email']), listAnd(['Email', '手機', '姓名'])]).toEqual(['', 'Email', 'Email、手機和姓名'])
  })
  const content = (people: number | null, consentUnknown: number): Content => ({ body, people, consentUnknown, headers: [], pii: [] })
  it.each([
    [90, 0, ''],
    [90, 5, '其中 5 人不知道有沒有同意收行銷訊息'],
    [90, 90, '全部都不知道有沒有同意收行銷訊息'],
    [null, 0, ''],
  ] as const)('放 %s 人、%s 人不知道', (people, unknown, text) => {
    expect(consentLine(content(people, unknown))).toBe(text)
  })
  it('登入提醒', () => {
    expect(REMIND).toBe('要重新輸入密碼的話，登入後先到「匯出紀錄」看有沒有這一份。')
  })
})

describe('那一句的其他細節', () => {
  it('「還沒看到」比的是最後一次送出的那一份', () => {
    const last = { ...body, attributes: [] }
    const two = { ...run, sent: [body, last] }
    expect(say({ step: 'unseen', run: two }, ctx({ now: contentKey(last) }))).toContain('查過了，還沒看到這次的名單。')
    expect(say({ step: 'unseen', run: two }, ctx({ now: contentKey(body) }))).toContain('先前送出的那一份還沒看到。')
  })
  it('受眾已刪除、還沒送過', () => {
    expect(say({ step: 'unstarted', why: { kind: 'deleted' } })).toBe(
      '這個受眾已經被刪除，沒有開始製作。以前匯出過的名單和紀錄不受影響。',
    )
  })
  it('正在製作中是提醒，不是錯誤', () => {
    const first: Flow = { step: 'unstarted', why: { kind: 'inProgress' } }
    expect(say(first)).toBe('你已經有一份「沉睡」正在製作，這次沒有另外開始。做完再匯出下一份。')
    expect(flowText(first, ctx())!.tone).toBe('warn')
    expect(flowText({ ...first, step: 'blocked', run }, ctx())!.tone).toBe('warn')
  })
  it('400 欄位還在重讀：先只寫沒有開始', () => {
    const flow: Flow = { step: 'blocked', why: { kind: 'invalid', error: err(400) }, run }
    expect(say(flow, ctx({ fields: { phase: 'reading', dropped: null } }))).toBe(
      '這次沒有開始製作。先前送出的那一次還沒看到，再送一次會先查一遍。',
    )
  })
  it('要提醒先看匯出紀錄的只有：不確定又過期、有未確認時被 401 擋', () => {
    const remind = (flow: Flow) => !!flowText(flow, ctx())!.remind
    expect(remind({ step: 'unsure', how: 'login', error: E401, run })).toBe(true)
    expect(remind({ step: 'blocked', why: { kind: 'login' }, run })).toBe(true)
    expect(remind(preFailure(E401))).toBe(false)
  })
  it('伺服器回過話的那幾句帶請求編號', () => {
    const id = (flow: Flow) => flowText(flow, ctx())!.error?.requestId
    expect(id({ step: 'unsure', how: 'sent', error: E500, run })).toBe('REQ-1')
    expect(id({ step: 'unsure', how: 'check', error: E500, run })).toBe('REQ-1')
    expect(id(preFailure(E500))).toBe('REQ-1')
    expect(id({ step: 'unstarted', why: { kind: 'rejected', error: err(422) } })).toBe('REQ-1')
  })
  it('版本、欄位、其他 4xx 自動關掉對話框；其餘留著', () => {
    const error = err(422)
    expect([isAuto({ kind: 'conflict' }), isAuto({ kind: 'invalid', error }), isAuto({ kind: 'rejected', error })]).toEqual([true, true, true])
    expect([isAuto({ kind: 'login' }), isAuto({ kind: 'deleted' }), isAuto({ kind: 'server', error })]).toEqual([false, false, false])
  })
  it('換新值被擋、沒送成', () => {
    expect(NOT_SENT.lead).toBe('這次沒有開始製作。')
  })
})

describe('剛被某人改過：英文、數字那一側留空格（F-39）', () => {
  it.each([
    ['Demo admin', '剛被 Demo admin 改過'],
    ['林佳穎', '剛被林佳穎改過'],
    ['Amy 陳', '剛被 Amy 陳改過'],
    ['陳 Amy', '剛被陳 Amy 改過'],
    ['', '剛用管理金鑰改過'],
  ])('名字「%s」：上方與右欄都是「%s」', (who, said) => {
    expect(changedBy(who)).toBe(said)
    const audience = { version: 4, who, phase: 'read' as const }
    const fields = { phase: 'read' as const, dropped: null }
    const top = topNotice({ block: null, changed: true, unconfirmed: false, name: '沉睡', audience, fields })
    expect(top.flatMap((p) => p.parts).join('')).toContain(`「沉睡」${said}，現在是第 4 版`)
    const rail = flowText({ step: 'unstarted', why: { kind: 'conflict' } }, { name: '沉睡', audience, fields, now: '' })
    expect(rail?.rest).toContain(`「沉睡」${said}，現在是第 4 版`)
  })
})
