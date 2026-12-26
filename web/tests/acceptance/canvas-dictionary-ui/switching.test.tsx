// @vitest-environment jsdom
/**
 * 驗收條件 3：換比較方式、換欄位、換事件後，畫面顯示的跟實際存的一致；不適用的值清空並標「還沒填」。
 * 規則同 .agent/reports/audience-builder-ui.ruling.md（只有新控制項看得到的值才存在；送出 = 照那個控制項讀出來的值），
 * 運算子以 journeys.md §4、fields.md §1 為準；換欄位重設比較與值（journey-builder.md「事件篩選」編輯）。
 * 起點分兩種：已存草稿載入（loaded）與剛在畫面上填的（typed）；條件節點與事件篩選各跑一次。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  REFS, SURFACES, and, backendFor, choose, cleanup, def, expectSame, leaf, notDirty, openEditor, openNode, openSheet, ready, resetEnv,
  rowsIn, savedLeaf, saveDraftNow, screen, selectNode, shown, sleep, teardown, userEvent, waitFor, within, type Kind, type Sheet, type Surface,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const NO_VALUE_OPS = ['IS_NULL', 'IS_NOT_NULL']

/** 切到 op 之後：畫面與草稿一致，值 = want；要填值卻空著就標「還沒填」 */
async function switchTo(s: Sheet, op: string, want: string[]) {
  await s.pick('比較', op)
  await waitFor(() => expect(shown(s.row()).op).toBe(op))
  const got = await s.saved()
  expect([...shown(s.row()).values].sort()).toEqual([...want].sort())
  expectSame(s.row(), got)
  if (!want.length && !NO_VALUE_OPS.includes(op)) expect(s.panel.textContent).toContain('還沒填')
}

// ---------- 換比較方式：已存草稿 ----------
type Row = [kind: Kind, from: string, value: unknown, to: string, want: string[]]
const COMMA = '台北,市'
const PAIR = [COMMA, '台中市']
const EN = ['白金,黑卡', '金卡']
const MATRIX: Row[] = [
  ['STRING', 'EQ', COMMA, 'NEQ', [COMMA]],
  ['STRING', 'EQ', COMMA, 'CONTAINS', [COMMA]],
  ['STRING', 'EQ', COMMA, 'IN', ['台北', '市']],
  ['STRING', 'EQ', COMMA, 'NOT_IN', ['台北', '市']],
  ['STRING', 'EQ', COMMA, 'IS_NULL', []],
  ['STRING', 'EQ', '台北市，台中市', 'IN', ['台北市', '台中市']],
  ['STRING', 'CONTAINS', '花、生', 'IN', ['花', '生']],
  ['STRING', 'CONTAINS', '花、生', 'EQ', ['花、生']],
  ['STRING', 'IN', [COMMA], 'NOT_IN', [COMMA]],
  ['STRING', 'IN', [COMMA], 'EQ', [COMMA]],
  ['STRING', 'IN', [COMMA], 'CONTAINS', [COMMA]],
  ['STRING', 'IN', [COMMA], 'IS_NULL', []],
  ['STRING', 'IN', PAIR, 'NOT_IN', PAIR],
  ['STRING', 'IN', PAIR, 'EQ', []],
  ['STRING', 'NOT_IN', PAIR, 'CONTAINS', []],
  ['STRING', 'NOT_IN', ['a', 'b'], 'IN', ['a', 'b']],
  ['STRING', 'NOT_IN', ['a', 'b'], 'NEQ', []],
  ['STRING', 'IS_NULL', undefined, 'EQ', []],
  ['STRING', 'IS_NULL', undefined, 'IN', []],
  ['ENUM', 'EQ', '白金,黑卡', 'NEQ', ['白金,黑卡']],
  ['ENUM', 'EQ', '白金,黑卡', 'IN', ['白金,黑卡']],
  ['ENUM', 'EQ', '白金,黑卡', 'NOT_IN', ['白金,黑卡']],
  ['ENUM', 'IN', EN, 'NOT_IN', EN],
  ['ENUM', 'IN', EN, 'EQ', []],
  ['ENUM', 'IN', ['白金,黑卡'], 'EQ', ['白金,黑卡']],
  ['ENUM', 'IN', EN, 'IS_NOT_NULL', []],
  ['ENUM', 'IS_NOT_NULL', undefined, 'IN', []],
  ['NUMBER', 'GT', 500, 'LTE', ['500']],
  ['NUMBER', 'GT', 500, 'EQ', ['500']],
  ['NUMBER', 'EQ', 500, 'GTE', ['500']],
  ['NUMBER', 'GT', 500, 'IS_NULL', []],
  ['NUMBER', 'IS_NULL', undefined, 'GT', []],
  ['ARRAY', 'CONTAINS', '保養, 蝦', 'IS_NULL', []],
  ['ARRAY', 'IS_NULL', undefined, 'CONTAINS', []],
]
const CASES = SURFACES.flatMap((sf) => MATRIX.map((m, i) => [sf, i, m[0], m[1], JSON.stringify(m[2] ?? null), m[3]] as const))

describe('換比較方式（已存草稿載入）', () => {
  it.each(CASES)('%s #%i：%s %s %s → %s', async (surface, i) => {
    const [kind, from, value, to, want] = MATRIX[i]
    const first = leaf(REFS[surface][kind], from, value)
    const s = await openSheet(surface, first)
    // 載入當下就一致（含清單裡的值本身有分隔符號）
    await waitFor(() => expectSame(s.row(), first))
    notDirty()
    await switchTo(s, to, want)
  })
})

describe('清單值本身含分隔符號：逐個列出，點掉後回到輸入框', () => {
  it.each(SURFACES)('%s：IN ["台北,市","台中市"] 點掉「台北,市」', async (surface) => {
    const s = await openSheet(surface, leaf(REFS[surface].STRING, 'IN', PAIR))
    expect(within(s.row()).queryByRole('textbox', { name: '值' })).toBeNull()
    await userEvent.click(within(s.row()).getByRole('button', { name: COMMA }))
    await waitFor(() => expect((within(s.row()).getByLabelText('值') as HTMLInputElement).value).toBe('台中市'))
    const got = await s.saved()
    expect(got?.value).toEqual(['台中市'])
    expectSame(s.row(), got)
  })
})

// ---------- 換比較方式：剛填的 ----------
describe('換比較方式（剛在畫面上填的）', () => {
  const start = async (surface: Surface, kind: Kind, op: string) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface][kind])
    await s.pick('比較', op)
    return s
  }
  const type = async (s: Sheet, text: string) => userEvent.type(within(s.row()).getByLabelText('值'), text)

  it.each(SURFACES)('%s：文字 等於「台北市, 台中市」→ 是其中之一 = 兩個值 → 等於 = 清空', async (surface) => {
    const s = await start(surface, 'STRING', 'EQ')
    await type(s, '台北市, 台中市')
    await switchTo(s, 'IN', ['台北市', '台中市'])
    await switchTo(s, 'EQ', [])
  })

  it.each(SURFACES)('%s：直接打「台北市，台中市」到是其中之一 = 兩個值', async (surface) => {
    const s = await start(surface, 'STRING', 'IN')
    await type(s, '台北市，台中市')
    const got = await s.saved()
    expect(got?.value).toEqual(['台北市', '台中市'])
    expectSame(s.row(), got)
    await switchTo(s, 'NOT_IN', ['台北市', '台中市'])
  })

  it.each(SURFACES)('%s：清單只有一個值 → 等於帶過去', async (surface) => {
    const s = await start(surface, 'STRING', 'IN')
    await type(s, '台北,')
    await switchTo(s, 'EQ', ['台北'])
  })

  it.each(SURFACES)('%s：只打分隔符號不算填了', async (surface) => {
    const s = await start(surface, 'STRING', 'EQ')
    await type(s, ',')
    await switchTo(s, 'IN', [])
  })

  it.each(SURFACES)('%s：數字 大於 500 → 等於 保留 → 沒填 → 大於 = 空', async (surface) => {
    const s = await start(surface, 'NUMBER', 'GT')
    await type(s, '500')
    await switchTo(s, 'EQ', ['500'])
    await switchTo(s, 'IS_NULL', [])
    await switchTo(s, 'GT', [])
  })

  it.each(SURFACES)('%s：固定選項挑兩個 → 等於 = 清空，草稿不留舊清單', async (surface) => {
    const s = await start(surface, 'ENUM', 'IN')
    await userEvent.click(within(s.row()).getByRole('button', { name: '金卡' }))
    await userEvent.click(within(s.row()).getByRole('button', { name: '銀卡' }))
    await switchTo(s, 'EQ', [])
  })

  it.each(SURFACES)('%s：是或否 是 → 沒填，不留 true', async (surface) => {
    const s = await start(surface, 'BOOLEAN', '是')
    await s.pick('比較', 'IS_NULL')
    const got = await s.saved()
    expect(got).toEqual(leaf(REFS[surface].BOOLEAN, 'IS_NULL'))
  })
})

// ---------- 換欄位 ----------
const SOURCES: Array<[Kind, string, unknown]> = [
  ['STRING', 'EQ', COMMA],
  ['STRING', 'IN', PAIR],
  ['NUMBER', 'GT', 500],
  ['ENUM', 'IN', EN],
  ['BOOLEAN', 'EQ', true],
  ['ARRAY', 'CONTAINS', '蝦'],
]
const TARGETS: Kind[] = ['STRING', 'STRING2', 'NUMBER', 'ENUM', 'BOOLEAN', 'ARRAY', 'DATE']
const FIELD_CASES = SURFACES.flatMap((sf) =>
  SOURCES.flatMap((src, i) => TARGETS.filter((t) => t !== src[0]).map((t) => [sf, i, `${src[0]} ${src[1]}`, t] as const)))

async function expectReset(s: Sheet, ref: string) {
  await waitFor(() => expect(shown(s.row()).field).toBe(ref))
  const got = await s.saved()
  const now = shown(s.row())
  expect(now.values, `換到 ${ref} 後不可留舊值`).toEqual([])
  expectSame(s.row(), got)
  const complete = now.opText === '是' || now.opText === '否' || NO_VALUE_OPS.includes(now.op)
  if (!complete) expect(s.panel.textContent).toContain('還沒填')
}

describe('換欄位：舊值清空、標「還沒填」，不帶進新欄位', () => {
  it.each(FIELD_CASES)('%s #%i：%s → %s', async (surface, i, _from, target) => {
    const [kind, op, value] = SOURCES[i]
    const s = await openSheet(surface, leaf(REFS[surface][kind], op, value))
    await s.pick('欄位', REFS[surface][target])
    await expectReset(s, REFS[surface][target])
  })

  it.each(SURFACES)('%s：剛填的值換欄位一樣清掉', async (surface) => {
    const s = await openSheet(surface, null)
    await s.pick('欄位', REFS[surface].STRING)
    await s.pick('比較', 'EQ')
    await userEvent.type(within(s.row()).getByLabelText('值'), COMMA)
    await s.pick('欄位', REFS[surface].STRING2)
    await expectReset(s, REFS[surface].STRING2)
    await s.pick('欄位', REFS[surface].STRING)
    await expectReset(s, REFS[surface].STRING)
  })
})

// ---------- 換事件 ----------
describe('換進入事件', () => {
  const change = async (label: string) => {
    await choose(await ready(() => screen.getByRole('combobox', { name: /哪件事|事件名稱/ }), 4), [label])
  }
  const filterOfSrc = async (s: Sheet) => {
    await saveDraftNow()
    await sleep(150)
    return savedLeaf(s.ed.state.definition, 'filter')
  }

  it.each([
    ['新事件有同名同型別的屬性（折扣代號）→ 原樣保留', leaf('properties.coupon_code', 'EQ', COMMA), '完成訂單'],
    ['新事件有同名同型別的清單條件 → 原樣保留', leaf('properties.coupon_code', 'IN', PAIR), '完成訂單'],
  ])('%s', async (_n, first, event) => {
    const s = await openSheet('filter', first)
    await change(event)
    const got = await filterOfSrc(s)
    expect(got).toEqual(first)
    expectSame(s.row(), got)
  })

  it.each([
    ['新事件沒有這個屬性', leaf('properties.coupon_code', 'EQ', COMMA), '瀏覽商品'],
    ['新事件沒有這個屬性（停用的舊欄位）', leaf('properties.old_no', 'EQ', 'A-1'), '完成訂單'],
    ['同一個鍵但型別不同（數字 → 文字）', leaf('properties.cart_total', 'GT', 500), '瀏覽商品'],
  ])('%s → 不適用的值清空並標「還沒填」，草稿不留舊條件', async (_n, first, event) => {
    const s = await openSheet('filter', first)
    await change(event)
    await waitFor(() => expect(shown(s.row()).values).toEqual([]))
    const got = await filterOfSrc(s)
    expect(JSON.stringify(got ?? null)).not.toContain(JSON.stringify(first.value))
    expectSame(s.row(), got)
    expect(s.panel.textContent).toContain('還沒填')
  })

  it('等事件節點換事件同一套', async () => {
    const d = def()
    d.nodes[2].config.event_filter = and(leaf('properties.order_total', 'GT', 500))
    const ed = backendFor(d)
    const panel = await openNode('等下單')
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    await choose(screen.getByRole('combobox', { name: '等這個事件' }), ['放入購物車'])
    await waitFor(() => expect(shown(rowsIn(panel)[0]).values).toEqual([]))
    await saveDraftNow()
    await sleep(150)
    expect(JSON.stringify(ed.state.definition.nodes[2].config.event_filter ?? null)).not.toContain('500')
    expect(panel.textContent).toContain('還沒填')
  })

  it('條件節點引用舊事件的屬性：換事件後打開條件，畫面寫的仍是草稿裡那一條（或兩邊都清掉）', async () => {
    const first = leaf('trigger.properties.coupon_code', 'IN', PAIR)
    const ed = backendFor(def({ condition: and(first) }))
    await openNode('進入點')
    await choose(await ready(() => screen.getByRole('combobox', { name: /哪件事|事件名稱/ }), 4), ['瀏覽商品'])
    await selectNode('分流判斷')
    const panel = await screen.findByRole('complementary', { name: /分流判斷/ })
    await ready(() => within(panel).getByLabelText('欄位'), 3)
    await saveDraftNow()
    await sleep(150)
    const got = savedLeaf(ed.state.definition, 'cond')
    expectSame(rowsIn(panel)[0], got)
  })
})

// ---------- 旅程設定的退出屬性 ----------
describe('退出屬性換欄位、換比較', () => {
  const open = async (first: unknown) => {
    const ed = backendFor(def({ settings: { global_exit: { on_match: 'EXITED', conditions: [first] } } }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4)
    const saved = async () => {
      await saveDraftNow()
      await sleep(150)
      return (ed.state.definition.settings.global_exit as { conditions: Array<{ field: string; operator: string; value?: unknown }> }).conditions[0]
    }
    return { ed, saved }
  }
  const empty = (v: unknown) => v === undefined || v === '' || (Array.isArray(v) && v.length === 0)

  it.each([
    ['數字 → 文字', leaf('total_spent', 'GT', 500), '會員分級'],
    ['固定選項清單 → 文字', leaf('level', 'IN', EN), '會員分級'],
    ['文字 → 數字', leaf('tier', 'EQ', COMMA), '累積消費'],
  ])('換欄位（%s）：舊值不留在畫面也不留在草稿', async (_n, first, target) => {
    const { saved } = await open(first)
    await choose(screen.getByRole('combobox', { name: '退出屬性 1' }), [target])
    const got = await saved()
    const box = screen.queryByLabelText('退出值 1') as HTMLInputElement | null
    expect(box?.value ?? '').toBe('')
    if (got.field !== first.field) expect(empty(got.value), JSON.stringify(got)).toBe(true)
    else expect.fail(`草稿仍是舊欄位：${JSON.stringify(got)}`)
  })

  it('兩個值的清單換成「等於」：畫面空、草稿也沒有舊清單', async () => {
    const { saved } = await open(leaf('tier', 'IN', PAIR))
    await choose(screen.getByLabelText('退出比較 1'), ['EQ'])
    const got = await saved()
    expect((screen.getByLabelText('退出值 1') as HTMLInputElement).value).toBe('')
    expect(got.operator).toBe('EQ')
    expect(empty(got.value), JSON.stringify(got)).toBe(true)
  })

  it('換成「沒填」：草稿不帶值', async () => {
    const { saved } = await open(leaf('total_spent', 'GT', 500))
    await choose(screen.getByLabelText('退出比較 1'), ['IS_NULL'])
    expect(await saved()).toEqual(leaf('total_spent', 'IS_NULL'))
  })
})
