/**
 * canvas-message-type-ui 共用（qa 撰寫，worker 不可改）。
 * 後端依 docs/contracts/journeys.md §3、§4.4、§5 mock；畫面依 docs/ui/suppression.md 與設計稿 ms-*、tv-*、sk-*。
 */
import { expect } from 'vitest'
import { DRAFT_PATH, json, nodeButton, screen, selectNode, userEvent, waitFor, within } from '../journey-canvas-ui/fixtures'
import { smallDef, type Def } from '../journey-canvas-ui/fixtures'

export const VALIDATE = `POST ${DRAFT_PATH}/validate`
export const SUBMIT = `POST ${DRAFT_PATH}/submit`

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const text = (el: Element | null = document.body) => (el?.textContent ?? '').replace(/\s+/g, ' ')
export const main = () => text(document.querySelector('main'))
export const dlg = () => screen.getByRole('dialog')
export const dtext = () => text(dlg())

export type Change = 'NEW' | 'CHANGED' | 'UNCHANGED'
export const txn = (node_id: string, node_name: string | null, change: Change, template_id = `tpl_${node_id}`, channel_id = 'mock_email') =>
  ({ node_id, node_name, template_id, channel_id, change })
export const THREE = () => [
  txn('send_paid', '付款完成通知', 'NEW', 'order_paid_v2'),
  txn('send_ship', '出貨通知', 'CHANGED', 'shipping_v3'),
  txn('send_otp', '驗證碼', 'UNCHANGED', 'otp_code', 'mock_sms'),
]
export const report = (transactional_nodes?: unknown[], over: Record<string, unknown> = {}) =>
  json({ valid: true, errors: [], warnings: [], ...(transactional_nodes && { transactional_nodes }), ...over })

/** 讀不到清單的說法（不是「沒有交易通知」） */
export const CANNOT = /(列不出|讀不到|查不到|沒有拿到)[^。]*交易通知|交易通知[^。]*(列不出|讀不到|查不到|沒有拿到)/
/** 宣稱沒有交易通知 */
export const CLAIMS_NONE = /(沒有|無|0 個)(任何)?交易通知|交易通知[：:]\s*(沒有|無)/

/** 清單裡含該節點名稱的那一列 */
export function item(name: string, scope: HTMLElement = document.body): HTMLElement {
  const hit = within(scope).queryAllByRole('listitem').find((li) => (li.textContent ?? '').includes(name))
  if (!hit) throw new Error(`清單沒有「${name}」；目前：${text(scope)}`)
  return hit
}

/** smallDef 的發送節點（send_vip「VIP 專屬關心」）帶指定類型 */
export function typedDef(message_type?: unknown): Def {
  const d = smallDef()
  const send = d.nodes.find((n) => n.id === 'send_vip')!
  if (message_type !== undefined) send.config.message_type = message_type
  return d
}
export const SEND = 'VIP 專屬關心'
export const sendPanel = async () => {
  await selectNode(SEND)
  return screen.findByRole('complementary', { name: new RegExp(SEND) })
}
export const marketing = () => screen.getByRole('radio', { name: /^行銷訊息/ }) as HTMLInputElement
export const transactional = () => screen.getByRole('radio', { name: /^交易通知/ }) as HTMLInputElement
export const cardText = () => text(nodeButton(SEND))

export async function openSubmit() {
  await userEvent.click(await screen.findByRole('button', { name: '送審' }))
  return screen.findByRole('dialog', { name: /送審？/ })
}
export const confirmSubmit = () => userEvent.click(within(dlg()).getByRole('button', { name: '送審' }))
export const cancelDialog = async () => {
  await userEvent.click(within(dlg()).getByRole('button', { name: '取消' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}
