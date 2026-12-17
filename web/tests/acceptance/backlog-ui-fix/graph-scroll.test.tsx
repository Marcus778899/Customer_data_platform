// @vitest-environment jsdom
/**
 * backlog-ui-fix：F-35 旅程頁 1440 寬開 9 節點分支旅程，圖右側被切、看不出後面還有節點。
 * v0.3.0 之後（node-card-unify）已改成可捲動並提示「右邊還有 N 個節點」；這裡把它固定住（回歸測試）。頁面不水平捲動的樣式前提在 css-rules.test.ts。內容寬 1160＝1440 寬螢幕。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { openJourney, resetEnv, teardown } from '../trace-branch-ui/fixtures'
import { GRAPH_W, fadeVisible, graphEl, hintText, mockGraphWidth, readBoxes, restoreGraphWidth, waitForPercent } from '../node-card-unify/helpers'

beforeEach(() => { resetEnv(); mockGraphWidth(GRAPH_W) })
afterEach(() => { cleanup(); teardown(); restoreGraphWidth() })

describe('F-35 旅程頁圖放不下時看得出還能捲動', () => {
  it('9 個節點的分支旅程：圖在自己的框裡可捲動，提示「右邊還有 N 個節點」、右緣有漸層，並有「看全圖」', async () => {
    openJourney()
    await waitFor(() => expect(readBoxes().length).toBe(10))
    await waitForPercent()
    expect(hintText()).toMatch(/右邊還有\s*\d+\s*個節點，左右滑動或按[「『]看全圖[」』]/)
    expect(fadeVisible()).toBe(true)
    expect(screen.getByRole('button', { name: '看全圖' })).toBeTruthy()
    expect(graphEl()!.getAttribute('tabindex')).toBe('0')
  })
})
