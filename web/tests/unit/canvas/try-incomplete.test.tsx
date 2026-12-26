// @vitest-environment jsdom
/** 沒填完的條件不進試算：不可誤報「條件互相矛盾」「每位客戶都會符合」。 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TryIt } from '../../../src/canvas/TryIt'
import { conditionSentence } from '../../../src/canvas/tryEval'
import type { Cond, CondGroup } from '../../../src/canvas/model'

afterEach(cleanup)

const leaf = (field: string, operator: string, value?: unknown): Cond =>
  value === undefined ? { type: 'attribute', field, operator } : { type: 'attribute', field, operator, value }
const group = (op: CondGroup['op'], ...children: Cond[]): CondGroup => ({ op, children })
const full = leaf('total_spent', 'GT', 500)

const UNFILLED: [string, Cond][] = [
  ['全空', leaf('', '')],
  ['只有欄位', leaf('tier', '')],
  ['只有比較', leaf('', 'EQ')],
  ['欄位＋比較沒填值', leaf('tier', 'EQ')],
  ['值是空字串', leaf('tier', 'EQ', '')],
  ['清單是空的', leaf('tier', 'IN', [])],
  ['比大小沒填值', leaf('total_spent', 'LTE')],
  ['換事件清掉後', leaf('trigger.properties.gift', '')],
]
const PLACES: [string, (l: Cond) => CondGroup][] = [
  ['且', (l) => group('AND', full, l)],
  ['或', (l) => group('OR', full, l)],
  ['不可以是（單獨）', (l) => group('AND', full, group('NOT', l))],
  ['巢狀群組', (l) => group('AND', full, group('OR', group('AND', l)))],
  ['不可以是裡的群組', (l) => group('OR', full, group('NOT', group('AND', l)))],
]
const ONLY: [string, (l: Cond) => CondGroup][] = [
  ['且', (l) => group('AND', l)],
  ['或', (l) => group('OR', l)],
  ['不可以是', (l) => group('NOT', l)],
  ['巢狀群組', (l) => group('AND', group('NOT', group('OR', l)))],
]
const show = (cond: CondGroup) => render(<TryIt cond={cond} entry={[]} />).container.textContent!
const WRONG = /互相矛盾|每位客戶都會符合|現在不會有客戶符合/

describe.each(UNFILLED)('%s', (_n, unfilled) => {
  it.each(PLACES)('跟填完的一列並存（%s）：只試算填完的那列', (_p, make) => {
    const text = show(make(unfilled))
    expect(text).not.toMatch(WRONG)
    expect(screen.getByText('一位會符合的客戶')).toBeTruthy()
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(screen.getByRole('status').querySelectorAll('li')).toHaveLength(1)
  })
  it.each(ONLY)('只有沒填完的（%s）：提示先加入條件', (_p, make) => {
    const text = show(make(unfilled))
    expect(text).not.toMatch(WRONG)
    expect(text).toContain('先加入條件並選好欄位')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('填完的條件照舊', () => {
  it('不用填值的比較算填完', () => {
    expect(show(group('AND', leaf('tier', 'IS_NULL')))).toContain('一位會符合的客戶')
  })
  it('值是 0、false 算填完', () => {
    show(group('AND', leaf('a', 'EQ', 0), leaf('b', 'EQ', false)))
    expect(screen.getByRole('status').querySelectorAll('li')).toHaveLength(2)
  })
  it('真的矛盾仍要顯示', () => {
    expect(show(group('AND', leaf('total_spent', 'GT', 10), leaf('total_spent', 'LT', 5), leaf('tier', '')))).toContain('互相矛盾')
  })
  it('面板頂端的句子仍寫出沒填完的列', () => {
    expect(conditionSentence(group('AND', full, leaf('tier', '')))).toContain('『會員等級』…')
  })
})
