// @vitest-environment jsdom
/** 驗收條件 1、6（面板）：訊息類型二選一、預設行銷、節點卡與讀屏名稱、節點明細一致；「被略過時」沒接線不寫旅程結束。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, cleanup, draftBody, editorBackend, json, openEditor, resetEnv, screen, teardown, userEvent, waitFor, within,
} from '../journey-canvas-ui/fixtures'
import { branchVersion, card, nodeStats, openJourney, STATS3, API, stat, announced } from '../trace-branch-ui/fixtures'
import { review } from '../journey-review-ui/fixtures'
import { SEND, cardText, marketing, sendPanel, text, transactional, typedDef } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

async function open(message_type?: unknown, extra: Parameters<typeof editorBackend>[0] = {}) {
  const ed = editorBackend({ def: typedDef(message_type), ...extra })
  await openEditor()
  const panel = await sendPanel()
  return { ed, panel }
}
const save = async (ed: ReturnType<typeof editorBackend>) => {
  await userEvent.click(screen.getByRole('button', { name: /^儲存草稿/ }))
  await waitFor(() => expect(ed.puts().length).toBeGreaterThan(0))
  return ed.lastPut().definition.nodes.find((n) => n.id === 'send_vip')!
}
const skippedSelect = (panel: HTMLElement) => within(panel).getByRole('combobox', { name: /^被略過時/ }) as HTMLSelectElement

describe('面板：這則是什麼訊息', () => {
  it.each([['沒有這個鍵', undefined], ['null', null], ['MARKETING', 'MARKETING']])('%s → 行銷訊息；卡片寫「發送」', async (_t, v) => {
    const { panel } = await open(v)
    expect(within(panel).getByRole('group', { name: '這則是什麼訊息' })).toBeTruthy()
    expect(marketing().checked).toBe(true)
    expect(transactional().checked).toBe(false)
    expect(cardText()).toContain('發送')
    expect(cardText()).not.toContain('交易通知')
    expect(text(panel)).toContain('封鎖名單上的人不會收到')
    expect(text(panel)).not.toMatch(/送審時.*管理員/)
  })

  it('TRANSACTIONAL → 勾交易通知；提醒管理員會確認；卡片（讀屏名稱）寫「交易通知」不寫「發送」', async () => {
    const { panel } = await open('TRANSACTIONAL')
    expect(transactional().checked).toBe(true)
    expect(text(panel)).toMatch(/送審時.*管理員.*交易通知/)
    expect(cardText()).toContain('交易通知')
    expect(cardText()).not.toContain('發送')
    expect(screen.getByRole('button', { name: new RegExp(`交易通知.*${SEND}`) })).toBeTruthy()
  })

  it('改成交易通知：卡片立刻跟著改、存檔帶 TRANSACTIONAL、其他設定不動', async () => {
    const { ed } = await open()
    await userEvent.click(transactional())
    expect(transactional().checked).toBe(true)
    expect(cardText()).toContain('交易通知')
    const saved = await save(ed)
    expect(saved.config.message_type).toBe('TRANSACTIONAL')
    expect(saved.config.template_id).toBe('cart_vip')
    expect(saved.config.channel_id).toBe('mock_default')
  })

  it('改回行銷訊息：存檔不再是 TRANSACTIONAL', async () => {
    const { ed } = await open('TRANSACTIONAL')
    await userEvent.click(marketing())
    expect(cardText()).not.toContain('交易通知')
    const saved = await save(ed)
    expect(saved.config.message_type ?? 'MARKETING').toBe('MARKETING')
  })

  it('存檔後重開：仍是交易通知', async () => {
    const { ed } = await open()
    await userEvent.click(transactional())
    await save(ed)
    cleanup()
    editorBackend({ def: ed.state.definition })
    await openEditor()
    await sendPanel()
    expect(transactional().checked).toBe(true)
  })

  it('不認得的類型：兩個都不勾、請使用者選', async () => {
    const { panel } = await open('PROMO')
    expect(marketing().checked).toBe(false)
    expect(transactional().checked).toBe(false)
    expect(text(panel)).toMatch(/請選.*行銷訊息.*交易通知/)
    expect(text(panel)).not.toContain('PROMO')
    await userEvent.click(marketing())
    expect(text(panel)).not.toMatch(/請選這則是/)
  })

  it('送審中：兩個選項都不能改', async () => {
    const rv = review()
    await open('TRANSACTIONAL', {
      routes: { [`GET ${DRAFT_PATH}`]: () => json(draftBody({ definition: typedDef('TRANSACTIONAL'), latest_review: rv })) },
      detail: { review_status: 'PENDING', latest_review: rv },
    })
    expect(marketing().matches(':disabled')).toBe(true)
    expect(transactional().matches(':disabled')).toBe(true)
    expect(transactional().checked).toBe(true)
  })

  it('用鍵盤可以切換（方向鍵）', async () => {
    await open()
    marketing().focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(transactional().checked).toBe(true)
  })
})

describe('面板：被略過時', () => {
  it('行銷：沒接線的選項不寫「旅程結束」，說明跟「送出後」走同一條路', async () => {
    const { panel } = await open()
    const first = skippedSelect(panel).options[0]
    expect(first.value).toBe('')
    expect(first.textContent).toContain('不另外處理')
    expect(first.textContent).not.toContain('結束')
    expect(text(panel)).toMatch(/跟「送出後」走同一條路/)
    expect(text(panel)).not.toMatch(/旅程結束|就此結束/)
  })

  it('交易通知：寫不會因為封鎖名單被略過', async () => {
    const { panel } = await open('TRANSACTIONAL')
    expect(text(panel)).toContain('交易通知不會因為封鎖名單被略過')
    expect(text(panel)).not.toMatch(/旅程結束|就此結束/)
  })

})

describe('旅程頁節點明細（唯讀）', () => {
  const version = (message_type?: unknown, wired = false) => {
    const v = branchVersion(3)
    const send = v.nodes.find((n) => n.id === 'send_vip')!
    if (message_type !== undefined) send.config.message_type = message_type
    if (wired) send.outputs.skipped = 'merge_1'
    return v
  }
  const statsWith = (ports: Record<string, number>) => {
    const s = nodeStats()
    s.items = s.items.map((i) => (i.node_id === 'send_vip' ? stat('send_vip', 4499, 4499, 0, ports) : i))
    return s
  }
  async function openNodeDetail(message_type?: unknown, opts: { ports?: Record<string, number>; wired?: boolean; stats?: () => Response | Promise<Response> } = {}) {
    openJourney({
      [`GET ${API}/versions/3`]: () => json(version(message_type, opts.wired)),
      [`GET ${STATS3}`]: opts.stats ?? (() => json(statsWith(opts.ports ?? { sent: 4182, skipped: 317 }))),
    })
    const c = await card(/VIP 專屬關心/)
    await userEvent.click(c)
    return { c, panel: await screen.findByRole('complementary', { name: /VIP 專屬關心/ }) }
  }

  it.each([['舊版本沒有類型', undefined], ['MARKETING', 'MARKETING']])('%s：節點種類寫行銷訊息，卡片不寫交易通知', async (_t, v) => {
    const { c, panel } = await openNodeDetail(v)
    expect(text(panel)).toContain('行銷訊息')
    expect(text(panel)).not.toContain('交易通知')
    expect(announced(c)).toContain('發送')
    expect(announced(c)).not.toContain('交易通知')
  })

  it('交易通知：明細、卡片文字、讀屏名稱一致', async () => {
    const { c, panel } = await openNodeDetail('TRANSACTIONAL', { ports: { sent: 9 } })
    expect(text(panel)).toContain('交易通知')
    expect(text(panel)).not.toContain('行銷訊息')
    expect(c.getAttribute('aria-label')).toContain('交易通知')
    expect(c.textContent).toContain('交易通知')
    expect(c.textContent).not.toContain('發送')
  })

  it('sent 寫「已排入發送」、skipped 沒接線也列「未發送（在封鎖名單上）」；不寫已送出／已發送／代碼', async () => {
    const { panel } = await openNodeDetail()
    await waitFor(() => expect(text(panel)).toContain('4,182'))
    const t = text(panel)
    expect(t).toMatch(/已排入發送[^0-9]*4,182/)
    expect(t).toMatch(/未發送（在封鎖名單上）[^0-9]*317/)
    expect(t).not.toMatch(/已發送|skipped|旅程結束/)
    expect(t).toMatch(/排入後.*封鎖.*已排入發送/)
    expect(t).toMatch(/有沒有送出/)
  })

  it('接了「被略過時」：一樣寫未發送與人次，不寫代碼', async () => {
    const { panel } = await openNodeDetail(undefined, { wired: true })
    await waitFor(() => expect(text(panel)).toContain('317'))
    expect(text(panel)).toMatch(/未發送（在封鎖名單上）/)
    expect(text(panel)).not.toContain('skipped')
  })

  it.each([
    ['讀取中', () => new Promise<Response>(() => {})],
    ['讀不到', () => json({ code: 'INTERNAL_ERROR', status: 500 }, 500)],
  ])('統計%s：仍寫類型，不寫任何人次', async (_t, stats) => {
    const { panel } = await openNodeDetail('TRANSACTIONAL', { stats })
    expect(text(panel)).toContain('交易通知')
    expect(text(panel)).not.toMatch(/(已排入發送|未發送)[^0-9]{0,12}\d/)
  })
})
