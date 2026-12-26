/**
 * canvas-dictionary-ui 驗收測試的字典、草稿與讀畫面工具（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/fields.md、journeys.md §4／§4.2 mock；畫面依 docs/ui/audience.md、journey-builder.md。
 *
 * 對 worker 的假設（規格沒寫死、測試必須定下來的）：
 *   - 事件與欄位用原生 <select>；option 的 value：事件 = event_name、欄位 = 條件裡的寫法
 *     （客戶屬性鍵、`properties.<鍵>`、`trigger.properties.<鍵>`）。「退出屬性」「判斷用的欄位」只比對顯示名稱或鍵。
 *   - 事件下拉的 aria-label／label：進入條件「哪件事」或「事件名稱」、等事件「等這個事件」、設定面板「達標事件」「退出事件 N」。
 *   - 條件列：aria-label「欄位」「比較」「值」。固定選項多選用點選鈕（button aria-pressed，名稱＝選項，同受眾畫面）或 checkbox／multiple select。
 *     寫不進逗號分隔輸入框的清單（值含 , ， 、）同樣逐個點選列出（docs/ui/audience.md、audience-builder-ui 仲裁）。
 *   - 是或否：比較選單直接列「是」「否」「有填」「沒填」，沒有值欄。
 */
import { expect } from 'vitest'
import {
  choose, editorBackend, eventDef, fieldDef, nodeButton, openEditor, saveDraftNow, screen, selectNode, userEvent, waitFor, within,
  type Call, type Def, type Dictionary, type Editor,
} from '../journey-canvas-ui/fixtures'
import { user } from '../shell/helpers'

export * from '../journey-canvas-ui/fixtures'
export { user }

export const ADMIN = user({ role: 'ADMIN' })
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')

/** 名稱刻意跟前端內建對照（購物車金額、會員等級…）不同：畫面寫得出來就一定是從字典拿的 */
export const richDictionary = (): Dictionary => {
  const at = { event: 'cart_item_added' }
  return {
    events: [
      eventDef('cart_item_added', '放入購物車'),
      eventDef('order_completed', '完成訂單'),
      eventDef('product_viewed', '瀏覽商品'),
      eventDef('old_checkout', '舊版結帳', 'DISABLED'),
      eventDef('old_unused', '沒人用的舊事件', 'DISABLED'),
    ],
    fields: [
      fieldDef('tier', '會員分級', 'STRING'),
      fieldDef('city', '所在城市', 'STRING'),
      fieldDef('total_spent', '累積消費', 'NUMBER'),
      fieldDef('level', '方案等級', 'ENUM', { allowed: ['金卡', '銀卡', '白金,黑卡'] }),
      fieldDef('vip', '是否貴賓', 'BOOLEAN'),
      fieldDef('tags', '興趣標籤', 'ARRAY'),
      fieldDef('birthday', '生日', 'DATE'),
      fieldDef('id_card', '身分證字號', 'STRING', { sensitivity: 'RESTRICTED' }),
      fieldDef('store_code', '門市代碼', 'STRING', { status: 'DISABLED' }),
      fieldDef('old_flag', '沒人用的舊欄位', 'STRING', { status: 'DISABLED' }),
      fieldDef('cart_total', '車內總額', 'NUMBER', at),
      fieldDef('coupon_code', '折扣代號', 'STRING', at),
      fieldDef('utm_source', '導流來源', 'STRING', at),
      fieldDef('channel', '下單方案', 'ENUM', { ...at, allowed: ['金卡', '銀卡', '白金,黑卡'] }),
      fieldDef('gift', '需要包裝', 'BOOLEAN', at),
      fieldDef('items', '商品類別', 'ARRAY', at),
      fieldDef('pickup_day', '取貨日', 'DATE', at),
      fieldDef('old_no', '舊單號', 'STRING', { ...at, status: 'DISABLED' }),
      fieldDef('order_total', '訂單總額', 'NUMBER', { event: 'order_completed' }),
      fieldDef('coupon_code', '折扣代號', 'STRING', { event: 'order_completed' }),
      fieldDef('cart_total', '瀏覽備註', 'STRING', { event: 'product_viewed' }),
    ],
    values: { 'F-p-tier': ['VIP', '一般客'] },
  }
}

export type Leaf = { type: 'attribute'; field: string; operator: string; value?: unknown }
export const leaf = (field: string, operator: string, value?: unknown): Leaf =>
  value === undefined ? { type: 'attribute', field, operator } : { type: 'attribute', field, operator, value }
export const and = (...children: unknown[]) => ({ op: 'AND', children })

export function def(opts: { event?: string; filter?: unknown; condition?: unknown; waitEvent?: string; settings?: Record<string, unknown> } = {}): Def {
  return {
    name: '棄單挽回', description: null, settings: opts.settings ?? {}, entry_node: 'start',
    nodes: [
      { id: 'start', type: 'StartNode', name: null, config: {}, outputs: { next: 'src_1' } },
      {
        id: 'src_1', type: 'EventSourceNode', name: '進入點',
        config: { event_name: opts.event ?? 'cart_item_added', ...(opts.filter ? { event_filter: opts.filter } : {}) }, outputs: { next: 'wait_ev' },
      },
      { id: 'wait_ev', type: 'WaitForEventNode', name: '等下單', config: { event_name: opts.waitEvent ?? 'order_completed', timeout: 'P1D' }, outputs: { occurred: 'cond_1', timeout: 'end_1' } },
      { id: 'cond_1', type: 'ConditionNode', name: '分流判斷', config: { condition: opts.condition ?? and() }, outputs: { yes: 'end_1', no: 'end_1' } },
      { id: 'end_1', type: 'EndNode', name: '流程結束', config: {}, outputs: {} },
    ],
  }
}

export type Routes = Record<string, (c: Call) => Response | Promise<Response>>
export const backendFor = (d: Def, extra: { routes?: Routes; me?: ReturnType<typeof user>; dictionary?: Dictionary } = {}): Editor =>
  editorBackend({ def: d, dictionary: extra.dictionary ?? richDictionary(), routes: extra.routes, me: extra.me })

export async function openNode(name: string) {
  await openEditor()
  await selectNode(name)
  return screen.findByRole('complementary', { name: new RegExp(name) })
}
export const select = (el: HTMLElement) => el as HTMLSelectElement
export const optionTexts = (el: HTMLElement) => [...select(el).options].filter((o) => o.value !== '').map((o) => (o.textContent ?? '').trim())
export const optionValues = (el: HTMLElement) => [...select(el).options].map((o) => o.value).filter(Boolean)
export const chosenText = (el: HTMLElement) => (select(el).selectedOptions[0]?.textContent ?? '').trim()
export const groupOfChosen = (el: HTMLElement) => select(el).selectedOptions[0]?.closest('optgroup')?.label ?? ''
/** 等字典到位：下拉有得選 */
export async function ready(el: () => HTMLElement, atLeast = 2) {
  await waitFor(() => {
    expect(select(el()).disabled).toBe(false)
    expect(select(el()).options.length).toBeGreaterThanOrEqual(atLeast)
  })
  return el()
}

export const rowsIn = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLSelectElement>('select[aria-label="欄位"]')].map((s) => s.closest('li, .cond-row, .leaf') as HTMLElement)

/** 一列條件在畫面上寫的是什麼 */
export function shown(row: HTMLElement) {
  const field = select(within(row).getByLabelText('欄位')).value
  const cmp = within(row).queryByLabelText('比較') as HTMLSelectElement | null
  const op = cmp?.value ?? ''
  const opText = cmp ? chosenText(cmp) : ''
  const values: string[] = []
  for (const el of row.querySelectorAll<HTMLElement>('[aria-label="值"]')) {
    if (el instanceof HTMLSelectElement) values.push(...[...el.selectedOptions].map((o) => o.value).filter(Boolean))
    else if (el instanceof HTMLInputElement && !el.disabled && el.type !== 'checkbox' && el.value !== '') {
      if (op === 'IN' || op === 'NOT_IN') values.push(...el.value.split(/[,，、]/).map((v) => v.trim()).filter(Boolean))
      else values.push(el.value)
    }
  }
  for (const b of row.querySelectorAll<HTMLElement>('button[aria-pressed="true"]')) values.push((b.textContent ?? '').trim())
  for (const c of row.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')) values.push((c.labels?.[0]?.textContent ?? c.value).trim())
  return { field, op, opText, values }
}

export type Surface = 'filter' | 'cond'
export const SURFACES: Surface[] = ['filter', 'cond']
export const NODE_OF: Record<Surface, string> = { filter: '進入點', cond: '分流判斷' }
export const REFS = {
  filter: { STRING: 'properties.coupon_code', STRING2: 'properties.utm_source', NUMBER: 'properties.cart_total', ENUM: 'properties.channel', BOOLEAN: 'properties.gift', ARRAY: 'properties.items', DATE: 'properties.pickup_day' },
  cond: { STRING: 'tier', STRING2: 'city', NUMBER: 'total_spent', ENUM: 'level', BOOLEAN: 'vip', ARRAY: 'tags', DATE: 'birthday' },
} as const
export type Kind = keyof (typeof REFS)['cond']

export interface Sheet {
  ed: Editor
  panel: HTMLElement
  row: () => HTMLElement
  /** 草稿裡這一列現在的樣子（按儲存草稿後）；沒寫進去 = undefined */
  saved: () => Promise<Leaf | undefined>
  pick: (label: '欄位' | '比較', value: string) => Promise<void>
}

export function savedLeaf(d: { nodes: Def['nodes'] }, surface: Surface): Leaf | undefined {
  const cfg = d.nodes.find((n) => n.id === (surface === 'filter' ? 'src_1' : 'cond_1'))!.config as Record<string, { children?: Leaf[] } | null>
  return cfg[surface === 'filter' ? 'event_filter' : 'condition']?.children?.[0]
}

/** first = 草稿已存的那一列；null = 從「加入條件」剛開始填 */
export async function openSheet(surface: Surface, first: Leaf | null, extra: Parameters<typeof backendFor>[1] = {}): Promise<Sheet> {
  const d = surface === 'filter' ? def({ filter: first ? and(first) : undefined }) : def({ condition: first ? and(first) : and() })
  const ed = backendFor(d, extra)
  const panel = await openNode(NODE_OF[surface])
  if (!first) {
    const add = within(panel).queryByRole('button', { name: '加入第一個條件' }) ?? within(panel).getByRole('button', { name: /^加入(欄位)?條件$/ })
    await userEvent.click(add)
  }
  const row = () => rowsIn(panel)[0]
  await waitFor(() => expect(row()).toBeTruthy())
  await ready(() => within(row()).getByLabelText('欄位'), 4)
  if (first) await waitFor(() => expect(shown(row()).field).toBe(first.field))
  return {
    ed, panel, row,
    saved: async () => {
      await saveDraftNow()
      await sleep(150)
      return savedLeaf(ed.state.definition, surface)
    },
    pick: async (label, value) => {
      await waitFor(() => within(row()).getByLabelText(label))
      await choose(within(row()).getByLabelText(label), [value])
    },
  }
}

/** 畫面與草稿是同一件事：欄位、比較、值都一致；沒寫進草稿的話，畫面上不可以留著看起來有效的值 */
export function expectSame(row: HTMLElement, saved: Leaf | undefined) {
  const s = shown(row)
  const see = `畫面 ${JSON.stringify(s)}／草稿 ${JSON.stringify(saved)}`
  if (!saved) {
    expect(s.values, see).toEqual([])
    return
  }
  expect(s.field, see).toBe(saved.field)
  if (s.opText === '是' || s.opText === '否') {
    expect({ operator: saved.operator, value: saved.value }, see).toEqual({ operator: 'EQ', value: s.opText === '是' })
    return
  }
  expect(s.op, see).toBe(saved.operator)
  const v = saved.value
  const list = v === undefined || v === '' ? [] : Array.isArray(v) ? v.map(String) : [String(v)]
  expect([...s.values].sort(), see).toEqual([...list].sort())
}

export const card = (name: string) => squash(nodeButton(name).textContent)
export const saveButton = () => screen.queryByRole('button', { name: /^(儲存草稿|重試儲存)/ })
export const notDirty = () => {
  const b = saveButton()
  expect(b === null || b.getAttribute('aria-disabled') === 'true' || (b as HTMLButtonElement).disabled, '不應顯示有未儲存的變更').toBe(true)
  expect(document.body.textContent).not.toContain('有未儲存的變更')
}
/** 畫面上任何地方都不必手打代碼 */
export const expectNoTypingCodes = () => {
  expect(document.body.textContent).not.toContain('手動輸入')
  expect(screen.queryByLabelText('欄位代碼')).toBeNull()
  expect(document.querySelector('option[value="__custom__"]')).toBeNull()
  expect(screen.queryByRole('textbox', { name: /事件|欄位|退出屬性/ })).toBeNull()
}
