import { describe, expect, it } from 'vitest'
import {
  blockSummary,
  cardFilterSummary,
  countIncomplete,
  countLeaves,
  depthOf,
  emptyGroup,
  emptyLeaf,
  filterIssues,
  filterLeafCount,
  filterSentence,
  issuesAt,
  leafInlineError,
  leafWire,
  mapTree,
  resetLeaves,
  toWire,
  treeFromWire,
  wireKey,
  type FLeaf,
} from '../../../src/canvas/eventFilter'
import { summaryOf } from '../../../src/canvas/model'

const leaf = (over: Partial<FLeaf>): FLeaf => ({ ...emptyLeaf(), ...over })
const GT500 = { op: 'AND', children: [{ type: 'attribute', field: 'properties.cart_total', operator: 'GT', value: 500 }] }

describe('leafWire／行內錯誤', () => {
  it('完整條件才有 wire；欄位一定要是 properties.<鍵>', () => {
    expect(leafWire(leaf({ field: 'properties.cart_total', operator: 'GT', text: '500', type: 'NUMBER' }))).toEqual(GT500.children[0])
    expect(leafWire(leaf({ field: 'properties.gift', operator: 'FALSE', type: 'BOOLEAN' }))).toEqual({ type: 'attribute', field: 'properties.gift', operator: 'EQ', value: false })
    expect(leafWire(leaf({ field: 'tier', operator: 'EQ', text: 'VIP' }))).toBeNull()
    expect(leafWire(leaf({ field: 'properties.cart_total' }))).toBeNull()
    expect(leafWire(leaf({ field: 'properties.cart_total', operator: 'GT', text: 'x' }))).toBeNull()
  })
  it('行內錯誤：數字比較填非數字；沒填完不算錯；原樣載入的不檢查', () => {
    expect(leafInlineError(leaf({ field: 'properties.cart_total', operator: 'GT', text: 'abc' }))).toContain('數字')
    expect(leafInlineError(leaf({ field: 'properties.cart_total' }))).toBeUndefined()
    expect(leafInlineError(leaf({ operator: 'GT', text: 'a', raw: { type: 'attribute', field: 'x', operator: 'GT' } }))).toBeUndefined()
  })
  it('換事件：不適用的清成空白列，都適用時回傳原本的樹', () => {
    const tree = treeFromWire({ op: 'AND', children: [GT500.children[0], { op: 'OR', children: [GT500.children[0]] }] })
    expect(resetLeaves(tree, () => true)).toBe(tree)
    const reset = resetLeaves(tree, () => false)
    expect(countIncomplete(reset)).toBe(2)
    expect(toWire(reset).filter).toBeNull()
  })
})

describe('樹與契約互轉', () => {
  it('載入後原樣寫回（含 raw 與無法編輯的葉節點），路徑依寫入後的位置', () => {
    const seg = { type: 'segment', segment_id: 's1' }
    const filter = { op: 'AND', children: [{ type: 'attribute', field: 'tier', operator: 'EQ', value: 'VIP' }, seg] }
    const tree = treeFromWire(filter)
    const { filter: out, paths } = toWire(tree)
    expect(out).toEqual(filter)
    expect([...paths.values()]).toEqual(['event_filter', 'event_filter.children[0]', 'event_filter.children[1]'])
    expect(tree.children[1].kind).toBe('unsup')
  })
  it('沒填完的條件與空群組不寫入；全空為 null', () => {
    const tree = { ...emptyGroup(), children: [emptyLeaf(), emptyGroup()] }
    expect(toWire(tree).filter).toBeNull()
    const full = leaf({ field: 'properties.cart_total', operator: 'GT', text: '1', type: 'NUMBER' })
    const t2 = { ...emptyGroup(), op: 'OR' as const, children: [emptyLeaf(), full, { ...emptyGroup(), children: [{ ...full, id: 'dup' }] }] }
    const w = toWire(t2)
    expect(w.filter?.op).toBe('OR')
    expect(w.filter?.children.length).toBe(2)
    expect(w.paths.get(full.id)).toBe('event_filter.children[0]')
  })
  it('根不是群組時包成 AND；null 為空樹', () => {
    expect(treeFromWire({ type: 'attribute', field: 'properties.a', operator: 'EQ', value: 'x' }).children.length).toBe(1)
    expect(treeFromWire(null).children).toEqual([])
    expect(treeFromWire(undefined).op).toBe('AND')
  })
  it('統計與更新：葉節點數、未完成數、深度、mapTree 移除／取代', () => {
    const a = leaf({ field: 'properties.a', operator: 'EQ', text: 'x' })
    const b = emptyLeaf()
    const inner = { ...emptyGroup(), children: [b] }
    const tree = { ...emptyGroup(), children: [a, inner] }
    expect(countLeaves(tree)).toBe(2)
    expect(countIncomplete(tree)).toBe(1)
    expect(depthOf(tree)).toBe(2)
    expect(mapTree(tree, a.id, () => null).children.length).toBe(1)
    expect(countLeaves(mapTree(tree, b.id, () => null))).toBe(1)
    expect((mapTree(tree, b.id, (n) => ({ ...(n as FLeaf), text: 'z' })).children[1] as { children: FLeaf[] }).children[0].text).toBe('z')
  })
  it('wireKey：null 與 undefined 相同', () => {
    expect(wireKey(undefined)).toBe(wireKey(null))
  })
})

describe('白話摘要', () => {
  it('單一條件句與多條件連接詞、群組', () => {
    expect(filterSentence(GT500)).toBe('「購物車金額」大於 500')
    const f = {
      op: 'OR',
      children: [
        { type: 'attribute', field: 'properties.utm_source', operator: 'IN', value: ['line', 'email'] },
        { op: 'NOT', children: [{ type: 'attribute', field: 'properties.coupon_code', operator: 'IS_NULL' }] },
        { op: 'AND', children: [GT500.children[0], GT500.children[0]] },
      ],
    }
    const s = filterSentence(f)
    expect(s).toContain('line、email')
    expect(s).toContain(' 或 ')
    expect(s).toContain('不是（「優惠碼」沒填）')
    expect(s).toContain('（「購物車金額」大於 500 且 「購物車金額」大於 500）')
    expect(filterSentence({ type: 'segment' })).toContain('無法編輯')
  })
  it('節點卡：沒有→null；1 項「大於 500・購物車金額」；2 項以上符合 N 項；等事件 N 項條件', () => {
    expect(cardFilterSummary('source', null)).toBeNull()
    expect(cardFilterSummary('source', { op: 'AND', children: [] })).toBeNull()
    expect(cardFilterSummary('source', GT500)).toBe('大於 500・購物車金額')
    expect(cardFilterSummary('source', { op: 'AND', children: [GT500.children[0], GT500.children[0]] })).toBe('符合 2 項條件')
    expect(cardFilterSummary('wait', GT500, '24 小時')).toBe('24 小時・1 項條件')
    expect(filterLeafCount(GT500.children[0])).toBe(1)
  })
  it('model.summaryOf 帶入篩選；沒有篩選維持原樣', () => {
    const src = { id: 's', type: 'EventSourceNode', name: null, config: { event_name: 'add_to_cart', event_filter: GT500 }, outputs: {} }
    expect(summaryOf(src)).toBe('大於 500・購物車金額')
    expect(summaryOf({ ...src, config: { event_name: 'add_to_cart' } })).toBe('事件 add_to_cart')
    const wait = { id: 'w', type: 'WaitForEventNode', name: null, config: { event_name: 'x', timeout: 'PT24H', event_filter: GT500 }, outputs: {} }
    expect(summaryOf(wait)).toBe('24 小時・1 項條件')
    expect(summaryOf({ ...wait, config: { event_name: 'x', timeout: null, event_filter: GT500 } })).toBe('不設時限・1 項條件')
    expect(summaryOf({ ...wait, config: { event_name: 'x', timeout: null } })).toBe('不設時限，事件 x')
    expect(summaryOf({ ...wait, config: { event_name: 'x', timeout: 'PT2H' } })).toBe('最多 2 小時，事件 x')
  })
  it('blockSummary：入口、等事件（逾時／不設時限）、沒填完提示', () => {
    const base = { event: 'add_to_cart', unlimited: false, incomplete: 0 }
    expect(blockSummary({ ...base, kind: 'source', filter: GT500 as never }).text).toContain('才會讓客戶進入')
    expect(blockSummary({ ...base, kind: 'wait', filter: GT500 as never }).text).toContain('繼續等到逾時')
    expect(blockSummary({ ...base, kind: 'wait', unlimited: true, filter: GT500 as never }).text).toContain('繼續等下去')
    expect(blockSummary({ ...base, kind: 'source', filter: null }).tone).toBe('todo')
    expect(blockSummary({ ...base, kind: 'wait', filter: null }).text).toContain('都算等到')
    expect(blockSummary({ ...base, kind: 'source', filter: null, incomplete: 1 }).text).toContain('尚未完成')
    expect(blockSummary({ ...base, event: '', kind: 'source', filter: GT500 as never, incomplete: 2 }).text).toMatch(/尚未填事件名稱.*2 項條件尚未完成/)
  })
})

describe('驗證錯誤對應', () => {
  const issues = [
    { field: 'definition.nodes[1].config.event_filter.children[0].value', message: 'v' },
    { field: 'definition.nodes[1].config.event_filter.children[0].field', message: 'f' },
    { field: 'definition.nodes[1].config.event_filter.children[0].operator', message: 'o' },
    { field: 'definition.nodes[1].config.event_filter.children[0]', message: 'r' },
    { field: 'definition.nodes[1].config.event_filter', message: 'root' },
    { field: 'definition.nodes[2].config.event_filter', message: 'other' },
    { field: 'definition.nodes[1].config.timeout', message: 'x' },
  ]
  it('只取該節點的 event_filter 錯誤，依路徑分到欄位／比較／值／整列', () => {
    const list = filterIssues(issues, 1)
    expect(list.length).toBe(5)
    expect(issuesAt(list, 'event_filter.children[0]')).toEqual({ row: ['r'], field: ['f'], operator: ['o'], value: ['v'] })
    expect(issuesAt(list, 'event_filter').row).toEqual(['root'])
    expect(issuesAt(list, undefined).row).toEqual([])
  })
})
