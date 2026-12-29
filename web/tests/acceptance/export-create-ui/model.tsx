// 建立的期望值（定案 2.1、2.2、2.3 的獨立寫法）與走到每一種狀態的步驟。qa 撰寫，worker 不可改；不從產品程式匯入任何東西。
import { expect } from 'vitest'
import {
  AUD, EXPORTS, ME, SID, SID2, atLogin, boxes, check, clickDialog, clickPage, debounce, dialog, dialogNames,
  esc, exportButton, fail, focusOk, forbiddenPage, goto, h1Text, once, openDialog, pageControl, pageControls, pageText,
  problem, norm, off, settle, startSend, EXPORT_BUTTON, type Body, type CWorld,
} from './fixtures'

// ---------- 回應的種類 ----------
export type Pre = 'ok' | 'offline' | '500' | '401' | '403'
export type Send = '201' | 'offline' | '500' | '401' | '403' | '404' | '409v' | '409p' | '400' | 'csrf'
export type Check = 'found' | 'none' | 'offline' | '500' | '401' | '403'
export type Login = 'in' | 'offline' | '500' | '401'
export const SENDS: Send[] = ['201', 'offline', '500', '401', '403', '404', '409v', '409p', '400', 'csrf']
export const PRE_FAILS = ['offline', '500', '401', '403'] as const
export const CHECK_FAILS = ['offline', '500', '401', '403'] as const
export const CHECKS: Check[] = ['found', 'none', ...CHECK_FAILS]
export const LOGINS: Login[] = ['in', 'offline', '500', '401']

// ---------- 狀態（2.2 的每一列） ----------
export type Kind =
  | 'idle'
  | 'preOffline' | 'pre500' | 'pre401' | 'no403' | 'noInProgress' | 'noDeleted' | 'noAuto409' | 'noAuto400'
  | 'sentOffline' | 'sent500' | 'checkOffline' | 'check500' | 'check401' | 'check403'
  | 'notSeen' | 'notSeenChanged'
  | 'blocked401' | 'blockedInProgress' | 'blockedDeleted' | 'blocked403' | 'blocked409' | 'blocked400'

/** 未確認的這一串 */
export const UNCONFIRMED: Kind[] = [
  'sentOffline', 'sent500', 'checkOffline', 'check500', 'check401', 'check403', 'notSeen', 'notSeenChanged',
  'blocked401', 'blockedInProgress', 'blockedDeleted', 'blocked403', 'blocked409', 'blocked400',
]
const UNSURE: Kind[] = ['sentOffline', 'sent500', 'checkOffline', 'check500', 'check401', 'check403']
const AUTO: Kind[] = ['noAuto409', 'noAuto400', 'blocked409', 'blocked400']

interface Row {
  says: RegExp[]
  /** 對話框的按鈕（依 2.2） */
  dialog: string[]
  /** 關掉之後頁面的按鈕；'export' = 照 1.2 */
  page: '查結果' | '再送一次' | '重新登入' | 'export' | 'deleted'
  requestId?: string
}
const CANT = /角色已經不能匯出名單/
const NOTYET = /先前送出的.{0,8}還沒看到.*先查/
const REMIND = /登入後.{0,8}匯出紀錄/
const unsure = (says: RegExp[], extra: Partial<Row> = {}): Row => ({ says, dialog: ['取消', '查結果'], page: '查結果', ...extra })

export const ROWS: Record<Exclude<Kind, 'idle'>, Row> = {
  preOffline: { says: [/沒有開始製作，現在連不上伺服器。還沒送出，可以再按一次。/], dialog: ['取消', '再試一次'], page: 'export' },
  pre500: { says: [/沒有開始製作，伺服器暫時無法回應/], dialog: ['取消', '再試一次'], page: 'export', requestId: 'REQ-INTERNAL_ERROR' },
  pre401: { says: [/沒有開始製作.{0,4}登入已經過期/], dialog: ['關閉', '重新登入'], page: 'export' },
  no403: { says: [/沒有開始製作，你的角色已經不能匯出名單。請管理員來做。/], dialog: ['關閉'], page: 'export' },
  noInProgress: { says: [/正在製作/, /沒有(另外)?開始/], dialog: ['關閉', '看正在製作的那一份'], page: 'export' },
  noDeleted: { says: [/這個受眾已經被刪除，沒有開始製作。/], dialog: ['看匯出紀錄', '回受眾列表'], page: 'deleted' },
  noAuto409: { says: [/還沒有開始製作。/, /剛被.*改過/, /第 4 版/, /看過再按一次/], dialog: [], page: 'export' },
  noAuto400: { says: [/還沒有開始製作。/, /「姓名」剛被改成高度敏感，不能匯出/, /已經幫你取消。其他勾選都還在。/], dialog: [], page: 'export' },
  sentOffline: unsure([/連線中斷，不確定有沒有開始製作。先查有沒有，再決定要不要重送。/]),
  sent500: unsure([/伺服器暫時無法回應，不確定有沒有開始製作。/], { requestId: 'REQ-INTERNAL_ERROR' }),
  checkOffline: unsure([/還是查不到，不確定有沒有開始製作。請稍後再查一次。/]),
  check500: unsure([/還是查不到，不確定有沒有開始製作。請稍後再查一次。/], { requestId: 'REQ-INTERNAL_ERROR' }),
  check401: unsure([/登入已經過期，不確定有沒有開始製作。/, REMIND], { dialog: ['關閉', '重新登入'], page: '重新登入' }),
  check403: unsure([CANT, /不確定有沒有開始製作/, /管理員/], { dialog: ['關閉'] }),
  notSeen: { says: [/查過了，還沒看到這次的名單。可以再送一次/], dialog: ['取消', '再送一次'], page: '再送一次' },
  notSeenChanged: { says: [/先前送出的.{0,8}還沒看到/, /現在的勾選/], dialog: ['取消', '再送一次'], page: '再送一次' },
  blocked401: { says: [/這次沒有開始製作.{0,4}登入已經過期/, REMIND], dialog: ['關閉', '重新登入'], page: '重新登入' },
  blockedInProgress: {
    says: [/正在製作/, /這次沒有開始製作/, /先前送出的那一次/], dialog: ['關閉', '看正在製作的那一份'], page: '再送一次',
  },
  blockedDeleted: { says: [/這次沒有開始製作/, /先前送出的.{0,8}可能已經做成/], dialog: ['看匯出紀錄', '回受眾列表'], page: 'deleted' },
  blocked403: { says: [/這次沒有開始製作/, CANT, /管理員/], dialog: ['關閉'], page: '再送一次' },
  blocked409: { says: [/這次沒有開始製作。/, /剛被.*改過/, NOTYET], dialog: [], page: '再送一次' },
  blocked400: { says: [/這次沒有開始製作。/, /「姓名」剛被改成高度敏感/, NOTYET], dialog: [], page: '再送一次' },
}

// ---------- 情境（跟著假後端走的紀錄） ----------
export interface Flow {
  w: CWorld
  kind: Kind
  /** 對話框開著嗎 */
  open: boolean
  /** 送出過的每一份（run） */
  sent: Body[]
}

/** 同一份的內容（不比欄名與順序） */
export const contentKey = (b: Pick<Body, 'segment_version' | 'identifiers' | 'attributes'>) =>
  JSON.stringify([b.segment_version, [...b.identifiers].sort(), [...b.attributes].sort()])

/** 畫面現在的勾選與版本 */
export function nowBody(w: CWorld): Body {
  const on = (name: string) => boxes().some((i) => i.checked && norm(i.labels?.[0]).startsWith(name))
  const ids = [['Email', 'EMAIL'], ['手機', 'PHONE'], ['會員編號', 'MEMBER_ID']].filter(([n]) => on(n)).map(([, t]) => t)
  const attributes = w.fields.filter((f) => f.status === 'ACTIVE' && on(f.display_name)).map((f) => f.field_id)
  return { segment_id: SID, segment_version: w.seg[SID].version, identifiers: ids, attributes }
}

// ---------- 2.1 的期望值 ----------
export type Want =
  | { at: 'export'; which: 'new' | 'found'; note: boolean }
  | { at: 'login' }
  | { at: 'screen'; kind: Kind }

const scr = (kind: Kind): Want => ({ at: 'screen', kind })

export function afterSend(run: boolean, r: Send): Want {
  // csrf = 第一次回 CSRF_INVALID，留在原頁時自動重送一次、做成
  if (r === '201' || r === 'csrf') return { at: 'export', which: 'new', note: false }
  if (r === 'offline') return scr('sentOffline')
  if (r === '500') return scr('sent500')
  if (r === '401') return run ? scr('blocked401') : { at: 'login' }
  if (r === '403') return scr(run ? 'blocked403' : 'no403')
  if (r === '404') return scr(run ? 'blockedDeleted' : 'noDeleted')
  if (r === '409p') return scr(run ? 'blockedInProgress' : 'noInProgress')
  if (r === '409v') return scr(run ? 'blocked409' : 'noAuto409')
  return scr(run ? 'blocked400' : 'noAuto400')
}
export function afterPre(r: Pre, send: Send): Want {
  if (r === 'offline') return scr('preOffline')
  if (r === '500') return scr('pre500')
  if (r === '401') return scr('pre401')
  if (r === '403') return scr('no403')
  return afterSend(false, send)
}
export function afterCheck(c: Check, sent: Body[], now: Body, then: 'stop' | Send): Want {
  if (c === 'found') return { at: 'export', which: 'found', note: contentKey(sent[0]) !== contentKey(now) }
  if (c === 'offline') return scr('checkOffline')
  if (c === '500') return scr('check500')
  if (c === '401') return scr('check401')
  if (c === '403') return scr('check403')
  if (then !== 'stop') return afterSend(true, then)
  // 還沒看到：內容跟最後送出的相同與否，決定哪一句
  return scr(contentKey(sent[sent.length - 1]) === contentKey(now) ? 'notSeen' : 'notSeenChanged')
}

// ---------- 走到每一種狀態 ----------

/** 假後端：讓送出的下一個 POST 回指定的結果 */
export function arrangeSend(w: CWorld, r: Send) {
  if (r === '201') return
  if (r === 'csrf') once(w, 'POST', EXPORTS, () => problem(403, 'CSRF_INVALID'))
  else if (r === '400') {
    once(w, 'POST', EXPORTS, () => {
      w.restrict('姓名')
      return problem(400, 'VALIDATION_FAILED')
    })
  } else if (r === '409v') {
    once(w, 'POST', EXPORTS, () => {
      w.bump()
      return problem(409, 'AUDIENCE_CONFLICT')
    })
  } else if (r === '409p') once(w, 'POST', EXPORTS, () => problem(409, 'EXPORT_IN_PROGRESS'))
  else if (r === '404') once(w, 'POST', EXPORTS, () => problem(404, 'AUDIENCE_NOT_FOUND'))
  else once(w, 'POST', EXPORTS, fail[r])
}
/** found = 先前送出的第一份其實做成了（跟畫面現在的內容可能不同） */
export function arrangeCheck(flow: Flow, c: Check) {
  const { w } = flow
  if (c === 'found') w.make(flow.sent[0])
  else if (c !== 'none') once(w, 'GET', EXPORTS, fail[c])
}
export function arrangeLogin(w: CWorld, l: Login) {
  if (l !== 'in') once(w, 'GET', ME, fail[l])
}

/** 送出的那一刻記下來 */
function remember(flow: Flow, before: number) {
  const posts = flow.w.posts()
  if (posts.length > before) flow.sent.push(posts[posts.length - 1])
}
export const counted = (w: CWorld) => ({
  posts: w.posts().length,
  lists: w.calls('GET', EXPORTS).length,
  audience: w.count('GET', AUD),
})

/** 重算與重讀結束 */
export async function settled() {
  await settle()
  await debounce()
}

/** 從剛開好的頁面走到某一種狀態，對話框仍開著（自己關掉的那幾種除外） */
export async function reach(w: CWorld, kind: Exclude<Kind, 'idle'>): Promise<Flow> {
  const flow: Flow = { w, kind, open: !AUTO.includes(kind), sent: [] }
  const doSend = async (r: Send) => {
    arrangeSend(w, r)
    const before = w.posts().length
    await startSend()
    remember(flow, before)
    await settled()
  }
  const checkOnce = async (c: Check) => {
    arrangeCheck(flow, c)
    await clickDialog('查結果')
    await settled()
  }
  const resend = async (r: Send) => {
    await checkOnce('none')
    arrangeSend(w, r)
    const before = w.posts().length
    await clickDialog('再送一次')
    remember(flow, before)
    await settled()
  }
  switch (kind) {
    case 'preOffline':
    case 'pre500':
    case 'pre401': {
      await openDialog()
      once(w, 'GET', EXPORTS, fail[kind === 'preOffline' ? 'offline' : kind === 'pre500' ? '500' : '401'])
      await clickDialog('開始製作')
      break
    }
    case 'no403': await doSend('403'); break
    case 'noInProgress': await doSend('409p'); break
    case 'noDeleted': await doSend('404'); break
    case 'noAuto409': await doSend('409v'); break
    case 'noAuto400': await doSend('400'); break
    case 'sentOffline': await doSend('offline'); break
    case 'sent500': await doSend('500'); break
    case 'checkOffline': await doSend('offline'); await checkOnce('offline'); break
    case 'check500': await doSend('offline'); await checkOnce('500'); break
    case 'check401': await doSend('offline'); await checkOnce('401'); break
    case 'check403': await doSend('offline'); await checkOnce('403'); break
    case 'notSeen': await doSend('offline'); await checkOnce('none'); break
    case 'notSeenChanged': {
      await doSend('offline')
      await checkOnce('none')
      await clickDialog('取消')
      await check('會員等級')
      await settled()
      await clickPage('再送一次')
      break
    }
    case 'blocked401': await doSend('offline'); await resend('401'); break
    case 'blockedInProgress': await doSend('offline'); await resend('409p'); break
    case 'blockedDeleted': await doSend('offline'); await resend('404'); break
    case 'blocked403': await doSend('offline'); await resend('403'); break
    case 'blocked409': await doSend('offline'); await resend('409v'); break
    case 'blocked400': await doSend('offline'); await resend('400'); break
  }
  await settled()
  return flow
}

// ---------- 畫面比對 ----------

const RELOAD = /重新整理/

export function screenMismatches(flow: Flow, kind: Kind): string[] {
  const bad: string[] = []
  if (atLogin()) return ['到了登入頁']
  if (forbiddenPage()) return ['換成整頁無權限']
  if (!/\/audience\/[^/]+\/export$/.test(window.location.pathname)) return [`網址變成 ${window.location.pathname}`]
  const row = ROWS[kind as Exclude<Kind, 'idle'>]
  const unconfirmed = UNCONFIRMED.includes(kind)
  const d = dialog()
  const text = d ? norm(d) : pageText()
  if (unconfirmed && RELOAD.test(norm(document.body))) bad.push('未確認時叫人重新整理')
  if (flow.open !== !!d) bad.push(flow.open ? '對話框不見了' : `對話框不該開著：${d && norm(d).slice(0, 120)}`)
  if (!focusOk()) bad.push('焦點在 body')

  if (row.page === 'deleted' && !flow.open) {
    if (h1Text() !== '這個受眾已經被刪除') bad.push(`沒有換成整頁已刪除（h1＝${h1Text()}）`)
    else if (document.activeElement !== document.querySelector('main h1')) bad.push('焦點不在整頁已刪除的標題')
    if (unconfirmed && !/先前送出的.{0,8}可能已經做成/.test(pageText())) bad.push('整頁沒寫先前那一次可能已經做成')
    if (!pageControl('看匯出紀錄')) bad.push('整頁沒有「看匯出紀錄」')
    return bad
  }
  // 頁面那一塊在關掉對話框後仍要寫；沒開始的那幾種只有「說明在頁面上方」的要寫
  if (flow.open || unconfirmed || AUTO.includes(kind)) {
    for (const re of row.says) if (!re.test(text)) bad.push(`沒寫 ${re}：${text.slice(0, 500)}`)
  }
  if (flow.open && row.requestId && !text.includes(row.requestId)) bad.push(`沒寫請求編號 ${row.requestId}`)
  if (/連線中斷|連不上/.test(text) && /REQ-/.test(text)) bad.push('斷線卻寫請求編號')
  if (flow.open && d) {
    const names = dialogNames()
    if (names.join() !== [...row.dialog].sort().join()) bad.push(`對話框按鈕是 [${names}]，應該是 [${row.dialog}]`)
    const active = document.activeElement as HTMLElement | null
    if (!active || !d.contains(active)) bad.push('焦點不在對話框裡')
    else if (!active.matches('button, a[href]') || off(active)) bad.push(`焦點不在能按的按鈕上（${active.tagName}）`)
  }
  const exportOff = () => {
    const all = pageControls(EXPORT_BUTTON)
    if (all.length === 0) bad.push('「匯出…」不見了')
    for (const b of all) if (!off(b)) bad.push(`未確認時「${norm(b)}」可以按`)
  }
  if (unconfirmed && row.page !== 'deleted') {
    exportOff()
    const need = row.page as string
    if (!pageControls(need).length) bad.push(`頁面上沒有「${need}」`)
    const locked = UNSURE.includes(kind)
    const wrong = boxes().filter((b) => off(b) !== locked)
    if (wrong.length) bad.push(locked ? '不確定時勾選框沒有鎖住' : '可以改選項時勾選框卻鎖住')
  }
  if (!unconfirmed && !flow.open && !exportButton()) bad.push('沒有「匯出…」')
  return bad
}

/** 比對期望值；回傳不符的每一項 */
export function mismatches(flow: Flow, want: Want): string[] {
  const { w } = flow
  if (want.at === 'login') return atLogin() ? [] : [`沒有到登入頁（${window.location.pathname}）：${pageText().slice(0, 300)}`]
  if (want.at === 'export') {
    const bad: string[] = []
    const newest = w.exports[0]
    if (window.location.pathname !== `/exports/${newest?.export_id}`) {
      return [`沒有到那一份（${window.location.pathname}）：${(dialog() ? norm(dialog()) : pageText()).slice(0, 300)}`]
    }
    if (dialog()) bad.push('對話框沒關')
    const note = /先前送出/.test(pageText())
    if (note !== want.note) bad.push(want.note ? '沒寫這是先前送出的那一份' : '多寫了先前送出的那一份')
    return bad
  }
  return screenMismatches(flow, want.kind)
}

// ---------- 離開 ----------
export type Close = 'button' | 'esc'
export const CLOSES: Close[] = ['button', 'esc']

/** 取消、關閉、Esc */
export async function close(how: Close) {
  if (how === 'esc') {
    await esc()
  } else {
    const names = ['取消', '關閉']
    const name = names.find((n) => dialogNames().includes(n))!
    expect(name, `對話框沒有關閉鈕：${norm(dialog())}`).toBeTruthy()
    await clickDialog(name)
  }
  await settled()
}
export async function leavePage(how: 'path' | 'segment') {
  await goto(how === 'path' ? '/account/password' : `/audience/${SID2}/export`)
  await settled()
}
export function stayedAway(how: 'path' | 'segment') {
  const bad: string[] = []
  const path = how === 'path' ? '/account/password' : `/audience/${SID2}/export`
  if (window.location.pathname !== path) bad.push(`網址變成 ${window.location.pathname}`)
  if (atLogin()) bad.push('到了登入頁')
  if (dialog()) bad.push('跳出對話框')
  if (forbiddenPage()) bad.push('變成整頁無權限')
  if (how === 'segment') {
    if (h1Text() !== '匯出「VIP 名單」的名單') bad.push(`不是另一個受眾的勾選頁（${h1Text()}）`)
    if (/不確定有沒有|還沒看到|這次沒有/.test(pageText())) bad.push('上一個受眾的狀態跟過來了')
  }
  return bad
}

