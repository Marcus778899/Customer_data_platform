// 不同的那一段加粗（review-diff.md 3.6「怎麼對」）
import { describe, expect, it } from 'vitest'
import { markBold, type Seg } from '../../../src/pages/review/diffSettings'

const segs = (...t: string[]): Seg[] => t.map((text) => ({ text, sep: '，' }))
const bold = (a: Seg[], b: Seg[]) => {
  const [x, y] = markBold(a, b)
  return [a.filter((_, i) => x[i]).map((s) => s.text), b.filter((_, i) => y[i]).map((s) => s.text)]
}

describe('markBold', () => {
  it.each([
    ['兩格一樣', segs('甲', '乙'), segs('甲', '乙'), [], []],
    ['配不到的', segs('甲', '乙'), segs('甲', '丙'), ['乙'], ['丙']],
    ['只多一段', segs('甲'), segs('甲', '乙'), [], ['乙']],
    ['同樣的字兩段算兩段', segs('甲', '甲'), segs('甲'), ['甲'], []],
    ['只是先後不同', segs('甲', '乙'), segs('乙', '甲'), ['甲', '乙'], ['乙', '甲']],
  ])('%s', (_t, a, b, x, y) => expect(bold(a, b)).toEqual([x, y]))

  const named = (name: string, ...t: string[]): Seg[] => [{ text: name, sep: '・', isName: true }, ...segs(...t)]
  it('名稱只跟名稱比：別段剛好同字也不相消', () => {
    expect(bold(named('等 1 天', '等 1 天'), named('新名', '等 1 天'))).toEqual([['等 1 天'], ['新名']])
  })
  it('名稱以外順序不同：不動名稱', () => {
    expect(bold(named('名', '甲', '乙'), named('名', '乙', '甲'))).toEqual([['甲', '乙'], ['乙', '甲']])
  })
  it('用 key 比、接在後面的說明不比', () => {
    const a: Seg[] = [{ text: '甲（第 2 版）', key: '甲', sep: '' }]
    const b: Seg[] = [{ text: '甲', key: '甲', sep: '' }, { text: '；說明', sep: '', plain: true }]
    expect(bold(a, b)).toEqual([[], []])
  })
})
