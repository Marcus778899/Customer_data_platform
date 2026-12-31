// @vitest-environment jsdom
/**
 * F-29（鎖住時已選的進入方式是深灰底白字，docs/ui/uat-fix-v0.5.0.md 1.2）、F-30（不能改的時候不出現連線教學提示）。
 * 要靠瀏覽器截圖確認：深灰那格實際看起來的樣子。
 * 檢視者打開編輯網址只看到「不能編輯」，沒有畫布。已停止的旅程打開編輯頁時單選鈕目前沒有鎖（不在這張單改），
 * 只驗「停用與否跟樣式一致」。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DRAFT_PATH, cleanup, draftBody, editorBackend, json, openEditor, problem, resetEnv, screen, selectNode, smallDef, start, teardown,
  typeInto, userEvent, user, waitFor, within, EDIT, type Def,
} from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { review } from '../journey-review-ui/fixtures'
import { cascaded, value } from './css'

beforeEach(() => { resetEnv(); mockLayout(); localStorage.clear() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

const ENTRY = { 事件: '加入購物車', 受眾: '沉睡客戶進入' } as const
type Entry = keyof typeof ENTRY
function defOf(entry: Entry): Def {
  const d = smallDef()
  if (entry === '受眾') {
    d.nodes[1] = {
      id: 'src_1', type: 'AudienceSourceNode', name: ENTRY.受眾, config: { segment_id: '', mode: 'ON_ENTER', debounce: 'P1D' }, outputs: { next: 'wait_1' },
    }
  }
  return d
}

type State = '可以改' | '審核中' | '已退回' | '已停止'
function backendFor(state: State, entry: Entry = '事件', routes: Parameters<typeof editorBackend>[0] = {}) {
  const def = defOf(entry)
  if (state === '審核中' || state === '已退回') {
    const rv = state === '審核中' ? review() : review({ status: 'REJECTED', reason: '再看看', decided_at: '2026-11-07T03:00:00Z' })
    return editorBackend({
      def,
      detail: { review_status: rv.status, latest_review: rv },
      routes: { [`GET ${DRAFT_PATH}`]: () => json(draftBody({ definition: def, latest_review: rv })) },
      ...routes,
    })
  }
  const detail = state === '已停止' ? { status: 'ABORTED', stopped_at: '2026-11-02T01:30:00Z', stop_reason: '活動結束', stopped_by: null } : {}
  return editorBackend({ def, detail, ...routes })
}
const settle = () => new Promise((r) => setTimeout(r, 250))
async function open() {
  await openEditor()
  await waitFor(() => expect(document.querySelectorAll('.react-flow__node').length).toBeGreaterThan(3))
  await settle()
}

const tip = () => screen.queryByRole('button', { name: '知道了' })
const tipText = () => (document.body.textContent ?? '').includes('從節點右邊的圓點按住')
const expectTip = async (shown: boolean) => {
  if (shown) await waitFor(() => expect(tip()).not.toBeNull())
  else {
    expect(tip(), '不能改的時候不出現「知道了」').toBeNull()
    expect(tipText()).toBe(false)
  }
}
/** 在還能改的草稿按過「知道了」（記在 localStorage，之後的畫面沿用） */
async function dismiss() {
  backendFor('可以改')
  await open()
  await userEvent.click(screen.getByRole('button', { name: '知道了' }))
  cleanup()
  teardown()
  resetStorageKeeping()
}
/** resetEnv 會清掉 localStorage：保住剛記下的「看過了」 */
function resetStorageKeeping() {
  const kept = Object.entries({ ...localStorage })
  resetEnv()
  for (const [k, v] of kept) localStorage.setItem(k, v as string)
}

describe('F-30：教學提示只在能改的時候出現', () => {
  it.each([
    ['可以改', false, true],
    ['可以改', true, false],
    ['審核中', false, false],
    ['審核中', true, false],
    ['已退回', false, true],
    ['已退回', true, false],
    ['已停止', false, false],
    ['已停止', true, false],
  ] as const)('%s、按過「知道了」=%s → 出現=%s', async (state, seen, shown) => {
    if (seen) await dismiss()
    backendFor(state)
    await open()
    await expectTip(shown)
  })

  it.each([false, true])('檢視者（按過=%s）：沒有畫布，也沒有提示', async (seen) => {
    if (seen) await dismiss()
    backendFor('可以改', '事件', { me: user({ role: 'VIEWER' }) })
    start(EDIT)
    await screen.findByText(/不能編輯旅程/)
    await settle()
    await expectTip(false)
    expect(document.querySelector('.canvas-wrap')).toBeNull()
  })

  it('鎖住時看過草稿不算「看過提示」：之後能改了照樣出現', async () => {
    backendFor('審核中')
    await open()
    await expectTip(false)
    cleanup()
    teardown()
    resetStorageKeeping()
    backendFor('已退回')
    await open()
    await expectTip(true)
  })

  it.each([
    ['DRAFT_IN_REVIEW', '這份草稿已送審，不能修改'],
    ['JOURNEY_ABORTED', '這個旅程已停止，不能再修改或發佈'],
  ])('開著的時候才變成不能改（儲存回 %s）：提示收掉', async (code, message) => {
    backendFor('可以改', '事件', { routes: { [`PUT ${DRAFT_PATH}`]: () => problem(409, code) } })
    await open()
    await expectTip(true)
    await selectNode('VIP 專屬關心')
    await typeInto('範本代碼', 'x')
    await userEvent.click(screen.getByRole('button', { name: /^儲存草稿/ }))
    await screen.findByText(message)
    await waitFor(() => expect(tip()).toBeNull())
  })
})

const radios = () => [...document.querySelectorAll<HTMLInputElement>('fieldset.way input[type="radio"]')]
const WIDTHS = [375, 768, 1440]
function looks(input: HTMLInputElement, width: number, hover = false) {
  const s = cascaded(input.closest('label')!, width, hover)
  return { background: value(s.background), color: value(s.color), border: value(s['border-color']), cursor: s.cursor }
}
const DARK = () => ({
  background: value('var(--color-neutral-fg)'), color: value('var(--color-primary-text)'), border: value('var(--color-neutral-fg)'), cursor: 'not-allowed',
})
const BLUE = () => ({ background: value('var(--color-primary)'), color: value('var(--color-primary-text)') })
async function openEntry(state: State, entry: Entry) {
  backendFor(state, entry)
  await open()
  await selectNode(ENTRY[entry])
  await waitFor(() => expect(radios()).toHaveLength(2))
  const on = radios().find((r) => r.checked)!
  expect(on, '前置條件：選中的就是這種進入方式').toBe(radios()[entry === '事件' ? 0 : 1])
  return { on, off: radios().find((r) => !r.checked)! }
}

describe.each(['事件', '受眾'] as const)('F-29：進入方式選「%s」', (entry) => {
  it('審核中：已選那格深灰底白字（滑鼠移上去也一樣），沒選那格不像可以按', async () => {
    const { on, off } = await openEntry('審核中', entry)
    expect(on.disabled && off.disabled, '前置條件：兩顆都停用').toBe(true)
    for (const w of WIDTHS) {
      expect(looks(on, w), `${w}`).toEqual(DARK())
      expect(looks(on, w, true), `${w} hover`).toEqual(DARK())
      for (const hover of [false, true]) {
        const s = looks(off, w, hover)
        expect(s.cursor, `${w} 沒選那格`).toBe('not-allowed')
        expect(s.background).not.toBe(BLUE().background)
        expect(s.background).not.toBe(DARK().background)
      }
    }
  })

  it.each(['可以改', '已退回'] as const)('%s：照舊是主色底白字、可以按', async (state) => {
    const { on, off } = await openEntry(state, entry)
    for (const w of WIDTHS) {
      expect(looks(on, w)).toMatchObject({ ...BLUE(), cursor: 'pointer' })
      expect(looks(off, w).cursor).toBe('pointer')
      expect(looks(off, w).background).not.toBe(BLUE().background)
    }
  })

  it('已停止：樣式跟著單選鈕有沒有停用走', async () => {
    const { on } = await openEntry('已停止', entry)
    expect(looks(on, 1440)).toMatchObject(on.disabled ? DARK() : BLUE())
  })
})

describe('F-29：畫布面板裡其他分段按鈕', () => {
  it('審核中：條件卡「全部符合」跟進入方式同一種深灰', async () => {
    backendFor('審核中')
    await open()
    await selectNode('是 VIP？')
    const panel = await screen.findByRole('complementary', { name: /是 VIP/ })
    const seg = within(panel).getByRole<HTMLButtonElement>('button', { name: '全部符合' })
    expect(seg.disabled).toBe(true)
    const s = cascaded(seg, 1440)
    expect({ background: value(s.background), color: value(s.color), border: value(s['border-color']), cursor: s.cursor }).toEqual(DARK())
  })
})
