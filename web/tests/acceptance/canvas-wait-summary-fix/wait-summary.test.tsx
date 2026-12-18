// @vitest-environment jsdom
/**
 * canvas-wait-summary-fix（uat v0.4.0 F-9）：事件名稱很長時，「等事件」節點卡第三行（.n-sum，單行省略號截斷）
 * 看不到等待上限。規格 docs/ui/journey-builder.md：文字不得被截斷；事件篩選節點卡「數字要在截斷點之前」。
 *
 * 判定「等待上限可見」（jsdom 不算版面，卡片內容寬約 167px、16px 字 ≈ 10 個全形字）：
 *   (a) 等待上限文字結束在摘要前 10 個字內（排在事件名稱之前，即在截斷點之前），或
 *   (b) app.css 所有 .cnode .n-sum 規則（含斷點內）都不是單行截斷（沒有 white-space: nowrap），讓文字完整顯示。
 * 卡片高度（120）與連線接點照 node-card-unify/helpers。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { and, cleanup, efBackend, efDef, leaf, nodeButton, openEditor, resetEnv, teardown, waitFor } from '../event-filter-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { anchorMismatches, readBoxes } from '../node-card-unify/helpers'

const LONG = 'demo_order_completed_with_a_very_long_event_name_ea4d5c'
const VISIBLE_CHARS = 10

const css = readFileSync(resolve(process.cwd(), 'src/styles/app.css'), 'utf8')
const sumRules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].split(',').some((s) => /\.cnode\s+\.n-sum$/.test(s.trim())))
const cssWraps = sumRules.length > 0 && sumRules.every((m) => !/white-space:\s*nowrap/.test(m[2]))

const sumOf = (name: string) => {
  const el = nodeButton(name).querySelector('.n-sum')
  if (!el) throw new Error(`節點「${name}」沒有 .n-sum`)
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function expectLimitVisible(summary: string, limit: RegExp, label: string) {
  const m = limit.exec(summary)
  expect(m, `${label}：摘要「${summary}」沒有等待上限（${limit}）`).not.toBeNull()
  if (cssWraps) return
  const end = (m?.index ?? 0) + (m?.[0].length ?? 0)
  expect(end, `${label}：摘要「${summary}」的等待上限在第 ${end} 個字結束，會被省略號截掉（要在前 ${VISIBLE_CHARS} 字內）`).toBeLessThanOrEqual(VISIBLE_CHARS)
}

const waitDef = (opts: { filter?: boolean; timeout?: string | null } = {}) => {
  const d = efDef(undefined, opts.filter ? and(leaf('properties.cart_total', 'GT', 500), leaf('properties.item_count', 'GTE', 2)) : undefined)
  const w = d.nodes.find((n) => n.type === 'WaitForEventNode')!
  w.name = '等訂單'
  w.config.event_name = LONG
  if (opts.timeout === null) delete w.config.timeout
  else if (opts.timeout) w.config.timeout = opts.timeout
  return d
}

beforeEach(() => {
  resetEnv()
  mockLayout()
})
afterEach(() => {
  cleanup()
  teardown()
  restoreLayout()
})

describe('等事件節點卡：事件名稱很長時等待上限仍看得到', () => {
  it('沒有篩選：「最多 24 小時」在截斷點之前（或完整顯示）', async () => {
    efBackend(waitDef())
    await openEditor()
    await waitFor(() => expect(nodeButton('等訂單')).toBeTruthy())
    expectLimitVisible(sumOf('等訂單'), /最多 24 小時/, '無篩選')
  }, 60000)

  it('沒有篩選、不設時限：「不設時限」在截斷點之前（或完整顯示）', async () => {
    efBackend(waitDef({ timeout: null }))
    await openEditor()
    await waitFor(() => expect(nodeButton('等訂單')).toBeTruthy())
    expectLimitVisible(sumOf('等訂單'), /不設時限/, '不設時限')
  }, 60000)

  it('有篩選：摘要就是「24 小時・2 項條件」，事件名稱不擠掉它', async () => {
    efBackend(waitDef({ filter: true }))
    await openEditor()
    await waitFor(() => expect(nodeButton('等訂單')).toBeTruthy())
    // 規格：等事件寫「24 小時・N 項條件」，整句很短、不含事件名稱，不會被截斷
    expect(sumOf('等訂單')).toBe('24 小時・2 項條件')
  }, 60000)

  it('事件名稱還是完整保留在摘要裡（沒有為了讓位而丟掉）', async () => {
    efBackend(waitDef())
    await openEditor()
    await waitFor(() => expect(nodeButton('等訂單')).toBeTruthy())
    expect(sumOf('等訂單')).toContain(LONG)
  }, 60000)
})

describe('其他節點卡與卡片版型不受影響', () => {
  it('進入條件、目標、結束等其他卡的摘要照舊', async () => {
    efBackend(waitDef())
    await openEditor()
    await waitFor(() => expect(nodeButton('結帳完成')).toBeTruthy())
    expect(sumOf('加入購物車')).toBe('事件 add_to_cart')
    expect(sumOf('結帳完成')).toBe('purchase')
  }, 60000)

  it('進入條件有篩選的摘要照舊（1 項「大於 500・購物車金額」）', async () => {
    efBackend(efDef(and(leaf('properties.cart_total', 'GT', 500))))
    await openEditor()
    await waitFor(() => expect(nodeButton('加入購物車')).toBeTruthy())
    expect(sumOf('加入購物車')).toMatch(/^大於 ?500・購物車金額$/)
  }, 60000)

  it('卡片等高（120）、寬 200，連線接點仍在右緣／入口', async () => {
    efBackend(waitDef())
    await openEditor()
    await waitFor(() => expect(readBoxes().length).toBe(5))
    await waitFor(() => expect(document.querySelectorAll('[data-testid^="rf__edge-"] path').length).toBeGreaterThan(0))
    expect(new Set(readBoxes().map((b) => b.h))).toEqual(new Set([120]))
    expect(new Set(readBoxes().map((b) => b.w))).toEqual(new Set([200]))
    expect(anchorMismatches(readBoxes(), 'editor')).toEqual([])
  }, 60000)
})

describe('樣式：每個斷點下 .n-sum 都不會把卡片撐高', () => {
  it('app.css 有 .cnode .n-sum 規則；任何規則都不用 display:none／visibility:hidden 藏掉摘要', () => {
    expect(sumRules.length).toBeGreaterThan(0)
    for (const m of sumRules) expect(m[2]).not.toMatch(/display:\s*none|visibility:\s*hidden/)
  })
  it('若 .n-sum 改成可換行，要限制行數（line-clamp）或保持卡片固定高，不可無限撐高', () => {
    if (!cssWraps) return
    for (const m of sumRules) expect(m[2], '可換行的 .n-sum 要有 line-clamp').toMatch(/line-clamp/)
  })
})
