// @vitest-environment jsdom
/** 手機選單比螢幕高時在選單裡捲（F-36）。jsdom 不算版面，只驗各寬度吃到的宣告。 */
import { describe, expect, it } from 'vitest'
import { cascaded, value } from '../../acceptance/uat-fix-round2-ui/css'

function drop() {
  document.body.innerHTML = '<div class="shell"><div class="stage"><header class="top"><details class="menu" open><div class="drop"></div></details></header></div></div>'
  return document.querySelector('.drop')!
}

describe('選單高度', () => {
  it.each([375, 667, 1024])('%ipx：高度扣掉標頭、超過就在選單裡捲', (width) => {
    const css = cascaded(drop(), width)
    // 絕對定位的 100% 是標頭高度，標頭折成兩行也跟著變
    expect(css.position).toBe('absolute')
    expect(css.top).toBe('100%')
    expect(value(css['max-height'])).toBe('calc(100dvh - 100%)')
    expect(css['overflow-y']).toBe('auto')
    expect(css['overscroll-behavior']).toBe('contain')
    // 只設上限：夠高時照內容高度
    expect(css.height).toBeUndefined()
  })

  it('捲到焦點項目時留的空間不小於焦點框 3px', () => {
    const pad = value(cascaded(drop(), 375)['scroll-padding-block'])!
    expect(parseFloat(pad) * 16).toBeGreaterThanOrEqual(3)
  })

  it('1025px 起不受影響', () => {
    const css = cascaded(drop(), 1025)
    expect(css['max-height']).toBeUndefined()
    expect(css['overflow-y']).toBeUndefined()
  })
})
