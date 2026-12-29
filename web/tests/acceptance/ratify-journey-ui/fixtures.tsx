/**
 * ratify-journey-ui 共用（qa 撰寫，worker 不可改）。句子一字不差取自 docs/ui/ratify-v0.5.0.md 1.1。
 * 期望值函式照規格的句子表獨立寫成，不引用實作。
 * 對 worker 的假設：除規格寫明的元素與 class（b.warn-text、.nw、p.muted、details.adv、.msg.warn.rv-note）外，不依賴版面結構。
 */
import { dictionaryRoutes, eventDef, richDictionary, type Dictionary } from '../canvas-dictionary-ui/fixtures'

export * from '../canvas-audience-ui/fixtures'

export const dictWithPing = (): Dictionary => {
  const d = richDictionary()
  d.events.push(eventDef('ping', '心跳'))
  return d
}
export { dictionaryRoutes }

/** textContent 剛好等於 sentence 的段落 */
export const paragraphs = (sentence: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll('p')].filter((p) => p.textContent === sentence)
export const flat = (el: Element | null = document.body) => el?.textContent ?? ''
/** scope 裡 textContent 剛好是 s 的 .nw */
export const nowrapTexts = (scope: ParentNode) => [...scope.querySelectorAll('.nw')].map((e) => e.textContent)

/* ---------- A1 事件屬性條件 ---------- */
export const SAY = {
  audienceOnly: '這是事件的屬性，現在用受眾進入，沒有事件可以比對。請換成客戶資料的欄位，或移除這個條件。',
  noEvent: '先在進入條件選好事件，才知道有沒有這個屬性。',
  notOnEvent: '進入旅程的事件沒有啟用這個屬性。請換一個，或請管理員到「欄位管理」確認。',
  disabled: '這個欄位已停用。請換一個，或請管理員到「欄位管理」啟用。',
  notEnabled: '這個欄位還沒啟用。請管理員到「欄位管理」啟用。',
  pickEventFirst: '先在進入條件選好事件，才有欄位可以選。',
  noProps: '這個事件沒有可選的屬性。請管理員到「欄位管理」啟用。',
} as const
/** 畫面上出現了哪幾句 */
export const said = (scope: Element) => Object.values(SAY).filter((s) => (scope.textContent ?? '').includes(s))

/** 入口組合：events = 每個事件入口選的事件（'' = 還沒選）；audience = 有沒有受眾入口 */
export interface Entries { events: string[]; audience: boolean }
export const ENTRIES: [string, Entries][] = [
  ['沒有任何入口', { events: [], audience: false }],
  ['事件入口、還沒選事件', { events: [''], audience: false }],
  ['事件入口、已選事件', { events: ['cart_item_added'], audience: false }],
  ['受眾入口', { events: [], audience: true }],
  ['受眾＋事件入口（沒選事件）', { events: [''], audience: true }],
  ['受眾＋事件入口（已選事件）', { events: ['cart_item_added'], audience: true }],
  ['兩個事件入口、其中一個選了', { events: ['', 'cart_item_added'], audience: false }],
]
export type FieldState = '啟用' | '停用' | '查不到'
/** richDictionary 裡放入購物車的屬性 */
export const PROP: Record<FieldState, string> = { 啟用: 'cart_total', 停用: 'old_no', 查不到: 'ghost' }

/** 條件節點、退出屬性、判斷用的欄位：trigger.properties.<鍵> 那一行說明；null = 不寫 */
export function expectedNote(e: Entries, state: FieldState): string | null {
  const chosen = e.events.some(Boolean)
  // 沒選事件就查不到事件屬性的定義，停用與否無從知道
  if (chosen && state === '啟用') return null
  if (chosen && state === '停用') return SAY.disabled
  if (chosen) return SAY.notOnEvent
  if (e.events.length === 0 && e.audience) return SAY.audienceOnly
  return SAY.noEvent
}

/* ---------- A9 發佈前人數 ---------- */
export type Hold = '有' | '沒有' | '不知道'
export type Action = '發佈' | '核准'
export const where = (names: string[]) => (names.length === 1 ? `「${names[0]}」` : '受眾')

/** 一個入口那一行的全文；publish = 送審、核准、審核頁（面板預覽為 false） */
export function expectedItem(o: { count: number; name: string; entries: number; cancelled: boolean; hold: Hold; publish: boolean }) {
  const who = o.entries > 1 ? `「${o.name}」` : '受眾'
  if (o.count === 0) return `0 人目前沒有人在${o.entries > 1 ? who : '這個受眾'}裡之後符合條件的人都會進入。`
  const n = `${o.count.toLocaleString('en-US')} 人`
  if (o.publish && o.hold !== '沒有' && !o.cancelled)
    return `${n}已經在${who}裡，不會因為這次發佈進入其中如果有正在等待放行的人，他們仍然由管理員決定。發佈之後才符合條件的人，才會開始走。`
  return `${n}已經在${who}裡，不會進入發佈之後才符合條件的人，才會開始走。`
}
export const computing = (names: string[]) => `正在算目前有多少人在${where(names)}裡。`
/** 算不出來那一塊的全文（不含按鈕） */
export function expectedFailure(o: { timeout: boolean; action: Action; names: string[]; hold: Hold; publish: boolean }) {
  const title = o.timeout ? '算太久，現在沒有人數' : '現在查不到人數'
  const hold = o.publish ? o.hold : '沒有'
  const main = !o.names.length
    ? ''
    : hold === '沒有'
      ? `${o.action}時已經在${where(o.names)}裡的人，一樣不會進入。`
      : `${o.action}時已經在${where(o.names)}裡的人，不會因為這次發佈進入。`
  const tail =
    hold === '有'
      ? '這個旅程還有客戶在等待放行，如果這次改了入口，他們也不會進入。'
      : hold === '不知道'
        ? '如果這個旅程有客戶在等待放行，而這次改了入口，他們也不會進入。'
        : ''
  return `${title}${main}${tail}`
}
