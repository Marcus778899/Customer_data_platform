// @vitest-environment jsdom
/**
 * 第 3 輪（仲裁第 4 節）：點狀線經過別條線的字時挖空，但箭頭不挖（docs/ui/uat-fix-v0.5.0.md 2.5 F-25）。
 * 保留的那一塊就是箭頭的大小：10×10、尖端超出終點 2px，箭頭朝右、朝上、朝下都要對。
 */
import { cleanup } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { defOf, draw, stubFlow } from '../uat-fix-journey-ui/draw'

beforeAll(stubFlow)
afterEach(cleanup)

const two = () =>
  defOf('m', [
    { id: 'm', x: 0, y: 0, out: { yes: 'p' } },
    { id: 'p', x: 272, y: 0, out: { yes: 'q', no: 'm' } },
    { id: 'q', x: 544, y: 0, out: { no: 'm' } },
  ])
/** 兩張卡在同一排，都接回上面（top 0、row 336）或下面（top 336、row 0）的 n0：終點在下緣或上緣 */
const stacked = (top: number, row: number) =>
  defOf('n0', [
    { id: 'n0', x: 976, y: top, out: { no: 'n2' } },
    { id: 'n2', x: 816, y: row, out: { yes: 'n6', no: 'n0' } },
    { id: 'n6', x: 1088, y: row, out: { no: 'n0' } },
  ])
const one = () =>
  defOf('m', [
    { id: 'm', x: 0, y: 0, out: { yes: 'p' } },
    { id: 'p', x: 272, y: 0, out: { no: 'm' } },
  ])

const rectOf = (r: Element) => ({ x: +r.getAttribute('x')!, y: +r.getAttribute('y')!, width: +r.getAttribute('width')!, height: +r.getAttribute('height')! })

describe('點狀線挖空時不挖箭頭', () => {
  // 箭頭 10×10，尖端超出終點 2px
  it.each([
    ['朝右', two(), 'q:no', 'L40 76', { x: 32, y: 71, width: 10, height: 10 }],
    ['朝上', stacked(0, 336), 'n6:no', 'L324 136', { x: 319, y: 134, width: 10, height: 10 }],
    ['朝下', stacked(336, 0), 'n6:no', 'L324 352', { x: 319, y: 344, width: 10, height: 10 }],
  ])('箭頭%s：不挖的那一塊剛好是箭頭', async (_n, def, id, end, keep) => {
    await draw(def)
    const g = document.querySelector(`[data-testid="rf__edge-${id}"]`)!
    expect(g.querySelector('path.react-flow__edge-path')!.getAttribute('d')!.endsWith(end), '前置條件：終點').toBe(true)
    expect(rectOf([...g.querySelectorAll('mask rect')].at(-1)!)).toEqual(keep)
  })

  it('沒有經過別條線的字的圖：沒有遮罩', async () => {
    await draw(one())
    expect(document.querySelector('mask')).toBeNull()
  })
})
