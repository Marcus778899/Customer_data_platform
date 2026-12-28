// @vitest-environment jsdom
/**
 * canvas-audience-ui：沒有受眾、受眾清單載入中與失敗、受眾已刪除、「新增受眾」離開時攔下（驗收條件 4）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  EDIT, NAME, SEG, all, audNode, audiences, cleanup, combo, deferred, eventNode, journey, json, open, openNode, pickAudience,
  problem, resetEnv, screen, seg, teardown, userEvent, waitFor, within, bodyText, sleep, notDirty, choose, expectNoSegmentId,
} from './fixtures'
import type { Def } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const NONE = { 'GET /api/v1/audiences': () => json({ items: [], next_cursor: null }) }
const newLink = (scope: HTMLElement) => within(scope).getByRole('link', { name: '新增受眾' })

const SURFACES: [string, string, () => Def, (panel: HTMLElement) => Promise<void>][] = [
  ['受眾入口', '進入沉睡客戶', () => journey(audNode({ segment_id: '' })), async () => {}],
  ['事件限定受眾', '進入點', () => journey(eventNode()), async () => { await choose(combo(/限定受眾/), ['只讓在受眾裡的人進入']) }],
  ['條件節點', '分流判斷', () => journey(eventNode()), async (p) => { await userEvent.click(within(p).getByRole('button', { name: '加入受眾條件' })) }],
]

describe.each(SURFACES)('還沒有任何受眾：%s', (_t, node, def, arrange) => {
  it('說明並提供「新增受眾」連結', async () => {
    open(def(), { routes: NONE })
    const panel = await openNode(node)
    await arrange(panel)
    await waitFor(() => expect(newLink(panel)).toBeTruthy())
    expect(panel.textContent).toMatch(/還沒有受眾|要先有受眾/)
  })

  it('有未儲存變更時點「新增受眾」會攔下', async () => {
    open(def(), { routes: NONE })
    const panel = await openNode(node)
    await arrange(panel)
    await userEvent.type(within(panel).getByLabelText('名稱'), '改')
    await waitFor(() => expect(newLink(panel)).toBeTruthy())
    await userEvent.click(newLink(panel))
    expect(await screen.findByRole('dialog', { name: '要把修改存成草稿嗎？' })).toBeTruthy()
    expect(window.location.pathname).toBe(EDIT)
  })
})

it('沒改東西點「新增受眾」直接到新增受眾頁', async () => {
  open(journey(audNode({ segment_id: '' })), { routes: NONE })
  const panel = await openNode('進入沉睡客戶')
  await waitFor(() => expect(newLink(panel)).toBeTruthy())
  await userEvent.click(newLink(panel))
  await waitFor(() => expect(window.location.pathname).toBe('/audience/new'))
})

describe('受眾清單載入中', () => {
  it('下拉停用，回來後可選', async () => {
    const gate = deferred<Response>()
    open(journey(audNode()), { routes: { 'GET /api/v1/audiences': () => gate.promise.then((r) => r.clone()) } })
    await openNode('進入沉睡客戶')
    expect(combo('哪個受眾').disabled).toBe(true)
    gate.resolve(json({ items: audiences(), next_cursor: null }))
    await waitFor(() => expect(combo('哪個受眾').disabled).toBe(false))
    expect(combo('哪個受眾').value).toBe(SEG.value)
  })
})

describe.each([
  ['受眾入口', '進入沉睡客戶', () => journey(audNode()), '哪個受眾'],
  ['事件限定受眾', '進入點', () => journey(eventNode({ profile_filter: seg(SEG.value) })), '哪個受眾'],
  ['條件節點', '分流判斷', () => journey(eventNode(), all(seg(SEG.value))), '受眾'],
] as const)('受眾清單載入失敗：%s', (_t, node, def, label) => {
  it('保留原本選的、下拉停用、可重試；不把設定當成受眾已刪', async () => {
    let fail = true
    const ed = open(def(), {
      routes: { 'GET /api/v1/audiences': () => (fail ? problem(500, 'INTERNAL_ERROR') : json({ items: audiences(), next_cursor: null })) },
    })
    const panel = await openNode(node)
    await waitFor(() => expect(panel.textContent).toContain('受眾選單載入失敗，目前的設定不受影響'), { timeout: 8000 })
    expect(combo(label, panel).disabled).toBe(true)
    expect(combo(label, panel).value).toBe(SEG.value)
    expect(panel.textContent).not.toContain('已經不存在')
    expectNoSegmentId()
    await sleep(200)
    notDirty()
    expect(ed.puts().length).toBe(0)
    fail = false
    await userEvent.click(within(panel).getByRole('button', { name: /重試/ }))
    await waitFor(() => expect(combo(label, panel).selectedOptions[0].textContent).toBe(NAME.value))
    expect(combo(label, panel).disabled).toBe(false)
  })
})

describe.each([
  ['受眾入口', '進入沉睡客戶', () => journey(audNode({ segment_id: SEG.gone })), '哪個受眾'],
  ['事件限定受眾', '進入點', () => journey(eventNode({ profile_filter: seg(SEG.gone) })), '哪個受眾'],
  ['條件節點', '分流判斷', () => journey(eventNode(), all(seg(SEG.gone))), '受眾'],
] as const)('原本選的受眾被刪了：%s', (_t, node, def, label) => {
  it('要求重選（標成錯誤、不露 ID）；只打開不改；重選後訊息消失', async () => {
    const ed = open(def())
    const panel = await openNode(node)
    await waitFor(() => expect(panel.textContent).toContain('原本選的受眾已經不存在'))
    const select = combo(label, panel)
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(select.selectedOptions[0].textContent).toContain('請重新選擇')
    expectNoSegmentId()
    await sleep(200)
    notDirty()
    expect(ed.puts().length).toBe(0)
    await pickAudience(label, NAME.vip, panel)
    await waitFor(() => expect(panel.textContent).not.toContain('原本選的受眾已經不存在'))
    expect(bodyText()).not.toContain('原本選的受眾已經不存在')
  })
})
