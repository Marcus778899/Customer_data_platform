// @vitest-environment jsdom
/**
 * 驗收條件 5（後半）：試算結果與設定的條件相符（journeys.md §4.1，含 v0.5.0 的向量 26～28），768 寬度試算欄位不斷行。
 * 樣本轉型由前端依欄位型別決定。假設：多選清單的樣本用逗號分隔，看起來像數字的元素當數字；
 * 是或否的樣本是下拉（是／否／沒填）；其他是文字框或下拉。
 * 向量 29（["1"] CONTAINS 1）畫面打不出字串元素的 "1"，由 worker 的單元測試跑。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withViewport } from '../condition-compare-ux/layout'
import {
  and, backendFor, choose, cleanup, def, leaf, openNode, resetEnv, squash, teardown, userEvent, waitFor, within,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

async function open(...leaves: unknown[]) {
  backendFor(def({ condition: and(...leaves) }))
  const panel = await openNode('分流判斷')
  const box = await waitFor(() => {
    const d = [...panel.querySelectorAll('details')].find((x) => x.querySelector('summary')?.textContent?.includes('試試看'))
    expect(d).toBeTruthy()
    return d as HTMLElement
  })
  return { panel, box }
}
async function fill(box: HTMLElement, name: string, text: string) {
  const el = await waitFor(() => within(box).getByLabelText(new RegExp(name)))
  if (el instanceof HTMLSelectElement) await choose(el, [text])
  else {
    await userEvent.clear(el)
    if (text) await userEvent.type(el, text)
  }
}
const verdict = (box: HTMLElement) => within(box).getAllByRole('status').map((s) => s.textContent ?? '').join(' ')
const expectVerdict = (box: HTMLElement, pass: boolean) =>
  waitFor(() => expect(verdict(box)).toContain(pass ? '這位客戶會符合' : '這位客戶不會符合'))

describe('試算依欄位型別', () => {
  it.each([
    [26, '5, 7', '5', true],
    [27, '5.0', '5', true],
    [28, '5', 'abc', false],
  ])('向量 %i：多選清單樣本 %s「包含」"%s"', async (_n, sample, value, pass) => {
    const { box } = await open(leaf('tags', 'CONTAINS', value))
    await fill(box, '興趣標籤', sample)
    await expectVerdict(box, pass)
  })

  it('多選清單「包含」文字：清單裡有才成立', async () => {
    const { box } = await open(leaf('tags', 'CONTAINS', '蝦'))
    await fill(box, '興趣標籤', '保養, 蝦')
    await expectVerdict(box, true)
    await fill(box, '興趣標籤', '保養')
    await expectVerdict(box, false)
  })

  it('數字欄位的「等於」把樣本當數字；文字欄位把 500 當文字', async () => {
    const { box } = await open(leaf('total_spent', 'EQ', 500), leaf('tier', 'EQ', '500'))
    await fill(box, '累積消費', '500')
    await fill(box, '會員分級', '500')
    await expectVerdict(box, true)
  })

  it('數字欄位條件還沒填值：樣本仍當數字，填好後立刻比得對', async () => {
    const { panel, box } = await open(leaf('total_spent', 'IS_NOT_NULL'))
    await fill(box, '累積消費', '0')
    await expectVerdict(box, true)
    await choose(within(panel).getByLabelText('比較'), ['GT'])
    await userEvent.type(within(panel).getByLabelText('值'), '5')
    await fill(box, '累積消費', '10')
    await expectVerdict(box, true)
  })

  it.each([[true, '是', true], [true, '否', false], [false, '否', true], [false, '是', false]])('是或否：條件 %s、樣本「%s」→ %s', async (value, sample, pass) => {
    const { box } = await open(leaf('vip', 'EQ', value))
    await fill(box, '是否貴賓', sample)
    await expectVerdict(box, pass)
  })

  it('固定選項含逗號的值整個比對', async () => {
    const { box } = await open(leaf('level', 'IN', ['白金,黑卡']))
    await fill(box, '方案等級', '白金,黑卡')
    await expectVerdict(box, true)
  })

  it('沒填只有「沒填」成立', async () => {
    const { box } = await open(leaf('tags', 'IS_NULL'))
    await expectVerdict(box, true)
  })

  it('欄位名用字典的顯示名稱（客戶資料與事件屬性）', async () => {
    const { box } = await open(leaf('total_spent', 'GT', 500), leaf('trigger.properties.coupon_code', 'EQ', 'x'))
    await waitFor(() => expect(box.textContent).toContain('累積消費'))
    expect(box.textContent).toContain('折扣代號')
    expect(box.textContent).not.toMatch(/total_spent|coupon_code/)
  })
})

describe('768 寬度：試算範例的欄名與值各一行（audience-ui fx-try）', () => {
  it('每一列不是左右兩欄', async () => {
    const { box } = await open(leaf('total_spent', 'GT', 500))
    const dt = await waitFor(() => {
      const el = box.querySelector('dt')
      expect(el).toBeTruthy()
      return el!
    })
    withViewport(768, () => {
      const st = getComputedStyle(dt.parentElement!)
      // grid-template-columns 去掉函式內的空白後，剩一段 = 單欄
      const tracks = st.gridTemplateColumns.replace(/\([^()]*(\([^()]*\))*[^()]*\)/g, '').trim().split(/\s+/).filter(Boolean)
      const stacked = (st.display === 'grid' && tracks.length <= 1) || st.display === 'block' || (st.display === 'flex' && st.flexDirection === 'column')
      expect(stacked, `${squash(dt.textContent)}：display=${st.display} columns=${st.gridTemplateColumns}`).toBe(true)
    })
  })
})
