// @vitest-environment jsdom
/**
 * F-9、F-13、F-19（旅程名稱）、F-20、B-9（docs/ui/uat-fix-v0.5.0.md 2.1）。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup, editorBackend, openEditor, problem, ref, resetEnv, screen, selectNode, skeleton, teardown, typeInto, userEvent, waitFor, within,
  DRAFT_PATH,
} from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { groups, splitDef } from '../canvas-card-ui/fixtures'
import { NOTE, REVIEW_PATH, journeyBackend, openJourney, review, scenario, start } from '../journey-review-ui/fixtures'

beforeEach(() => { resetEnv(); mockLayout(); localStorage.clear() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

describe('F-9：審核頁的送審說明', () => {
  const AFTER = '核准前上線的仍是 v3。'
  async function open(o: Parameters<typeof journeyBackend>[0]) {
    journeyBackend(o)
    start(REVIEW_PATH)
  }
  const para = (text: string) => [...document.querySelectorAll('p')].filter((p) => p.textContent === text)

  it.each([
    ['有說明', NOTE, `說明：「${NOTE}」`],
    ['沒有說明', null, '沒有送審說明。'],
  ])('%s、有上線版本：兩段', async (_n, note, first) => {
    // 審核頁的說明讀自草稿帶的 latest_review
    await open({ kind: 'pending', reviews: [review({ note })], draft: { ...scenario('pending').draft, latest_review: review({ note }) } })
    await waitFor(() => expect(para(first)).toHaveLength(1))
    const [second] = para(AFTER)
    expect(second, '「核准前上線的仍是 v3。」自己一段').toBeTruthy()
    expect(para(first)[0].nextElementSibling).toBe(second)
    expect(second.classList.contains('muted')).toBe(true)
    expect(second.style.margin).toMatch(/^var\(--space-1\) 0(px)? 0(px)?$/)
  })

  it('沒有上線的版本：只有第一段', async () => {
    await open({ kind: 'pending', detail: { status: 'DRAFT', latest_version: null, published_at: null, versions: [] }, reviews: [review({ base_version: null })] })
    await waitFor(() => expect(para(`說明：「${NOTE}」`)).toHaveLength(1))
    expect(document.body.textContent).not.toContain('核准前上線的仍是')
  })
})

describe('F-13：旅程已停止的提示條', () => {
  it.each([
    ['有停止者', ref('u3', '王小華'), '王小華'],
    ['沒有名字', null, '管理金鑰'],
  ])('%s：名字 時間 停止。', async (_n, by, name) => {
    editorBackend({
      detail: { status: 'ABORTED', stopped_at: '2026-11-02T01:30:00Z', stop_reason: '活動結束', stopped_by: by },
      routes: { [`PUT ${DRAFT_PATH}`]: () => problem(409, 'JOURNEY_ABORTED') },
    })
    await openEditor()
    await selectNode('VIP 專屬關心')
    await typeInto('範本代碼', 'x')
    await userEvent.click(await screen.findByRole('button', { name: /^儲存草稿/ }))
    const alert = await screen.findByRole('alert', {}, { timeout: 8000 })
    await waitFor(() => expect(alert.textContent).toMatch(new RegExp(`${name} [^「」，。]*09:30 停止。你的未儲存修改無法送出。`)))
    expect(alert.textContent).not.toContain('停止者')
  })
})

describe('F-19：旅程名稱自己包 .h1-nm', () => {
  const nameOf = (h1: HTMLElement) => h1.querySelector(':scope > .h1-nm')
  it('旅程頁', async () => {
    await openJourney()
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(nameOf(h1)?.textContent).toBe('棄單挽回')
  })
  it.each([['棄單挽回挽回挽回', '棄單挽回挽回挽回'], ['', '未命名旅程']])('編輯頁（名稱「%s」）', async (name, shown) => {
    editorBackend({ def: skeleton(name) })
    await openEditor()
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(nameOf(h1)?.textContent).toBe(shown)
    expect(h1.textContent).toContain('草稿 v')
  })
})

describe('F-20：還沒有入口時不出現教連線的提示條', () => {
  const tip = () => screen.queryByRole('button', { name: '知道了' })
  it('空白草稿沒有；選好入口後才出現', async () => {
    editorBackend({ def: skeleton() })
    await openEditor()
    await screen.findByText('客戶怎麼進入這個旅程？')
    expect(tip()).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '做了某件事' }))
    await waitFor(() => expect(tip()).not.toBeNull())
    expect(screen.queryByText('客戶怎麼進入這個旅程？')).toBeNull()
  })
  it('有其他節點但沒有入口：也沒有', async () => {
    editorBackend({
      def: {
        ...skeleton(),
        nodes: [...skeleton().nodes, { id: 'end', type: 'EndNode', name: '結束', config: {}, outputs: {} }],
      },
    })
    await openEditor()
    await waitFor(() => expect(document.querySelectorAll('.react-flow__node')).toHaveLength(2))
    expect(tip()).toBeNull()
  })
  it('已經有入口的草稿照舊出現', async () => {
    editorBackend()
    await openEditor()
    await waitFor(() => expect(tip()).not.toBeNull())
  })
})

describe('B-9：A/B 分組的移除鈕', () => {
  it('可讀名稱帶組名，組名空白用第 N 組；看得到的字仍是「移除」', async () => {
    const gs = groups(3).map((g, i) => (i === 1 ? { ...g, label: '' } : g))
    editorBackend({ def: splitDef(gs), revision: 1 })
    await openEditor()
    await selectNode('分流測試')
    const panel = (await screen.findByText(/分組（2 到 10 組/)).closest('fieldset')!
    const buttons = within(panel).getAllByRole('button', { name: /^移除/ })
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['移除「方案A」', '移除第 2 組', '移除「方案C」'])
    expect(buttons.map((b) => b.textContent)).toEqual(['移除', '移除', '移除'])
  })
  it('改了組名，可讀名稱跟著改', async () => {
    editorBackend({ def: splitDef(groups(3)), revision: 1 })
    await openEditor()
    await selectNode('分流測試')
    const input = (await screen.findAllByLabelText(/^組名/))[2]
    await userEvent.clear(input)
    await userEvent.type(input, '新名字')
    await waitFor(() => expect(screen.getByRole('button', { name: '移除「新名字」' })).toBeTruthy())
  })
})
