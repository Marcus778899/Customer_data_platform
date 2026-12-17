/**
 * backlog-ui-fix：樣式規則（docs/ui/backlog-ui.md；來源 docs/ui/backlog-ui/delta.css）。
 * 斷點行為：卡片模式（<= 640px）才隱藏沒有草稿的「審核」格；表格模式（頂層）不可隱藏。
 */
import { describe, expect, it } from 'vitest'
import { css, decl, rules, split } from './css'

const { media, top } = split(css)
const narrow = media.filter((m) => /max-width:\s*640px/.test(m.query))

describe('旅程列表審核欄', () => {
  it('表頭不斷字：table.jlist th { white-space: nowrap }', () => {
    expect(rules(css, /^table\.jlist th$/).some((r) => decl(r, 'white-space') === 'nowrap')).toBe(true)
  })

  it('審核格 .rv-cell 直向兩行（狀態在上、草稿 vN 在下）', () => {
    const r = rules(top, /^\.rv-cell$/)
    expect(r.length).toBeGreaterThan(0)
    expect(r.some((b) => decl(b, 'flex-direction') === 'column')).toBe(true)
  })

  it('td.rv-none 只在 <= 640px 卡片模式隱藏；表格模式（頂層）不隱藏', () => {
    expect(rules(top, /rv-none/).some((b) => decl(b, 'display') === 'none'), '頂層不可隱藏').toBe(false)
    expect(narrow.some((m) => rules(m.body, /rv-none/).some((b) => decl(b, 'display') === 'none')), '640px 以下要隱藏').toBe(true)
  })

  it('卡片模式審核行：欄名與徽章同一排（td.rv-td 為 flex）', () => {
    expect(narrow.some((m) => rules(m.body, /rv-td/).some((b) => decl(b, 'display') === 'flex'))).toBe(true)
  })
})

describe('審核對話框', () => {
  it('.dlg-field 不被撐高：flex: 0 0 auto', () => {
    expect(rules(css, /^\.dlg-field$/).some((b) => decl(b, 'flex')?.replace(/\s+/g, ' ') === '0 0 auto')).toBe(true)
  })
  it('.dlg-title text-wrap: balance', () => {
    expect(rules(css, /^\.dlg-title$/).some((b) => decl(b, 'text-wrap') === 'balance')).toBe(true)
  })
})

describe('軌跡頁', () => {
  it('「已中止」步驟不再用會撞到跳到主要內容連結的 .skip：.step.skip 規則已刪、.step.stopped .dot 存在', () => {
    expect(rules(css, /\.step\.skip/).length).toBe(0)
    expect(rules(css, /\.step\.stopped \.dot$/).length).toBeGreaterThan(0)
  })
  it('已取消步驟與節點、中止節點、發生問題節點的樣式存在', () => {
    expect(rules(css, /\.step\.cancel \.dot$/).length).toBeGreaterThan(0)
    for (const c of ['cancelled', 'stopped', 'failed']) expect(rules(css, new RegExp(`^\\.node\\.${c}$`)).length, c).toBeGreaterThan(0)
  })
  it('發送紀錄結果格 .res-cell 徽章與原因同排（flex、可換行）；時間欄不斷行', () => {
    expect(rules(css, /\.res-cell$/).some((b) => decl(b, 'display') === 'flex' && decl(b, 'flex-wrap') === 'wrap')).toBe(true)
    expect(rules(css, /\.res-why$/).some((b) => decl(b, 'white-space') === 'nowrap')).toBe(true)
    expect(rules(css, /td\.nw$/).some((b) => decl(b, 'white-space') === 'nowrap')).toBe(true)
  })
  it('節點名 text-wrap: balance', () => {
    expect(rules(css, /^\.node \.n-name$/).some((b) => decl(b, 'text-wrap') === 'balance')).toBe(true)
  })
})

describe('F-35 頁面本身不水平捲動（圖在框內捲動）', () => {
  it('.graph overflow-x: auto；.graph-split 的欄 minmax(0, 1fr)，不被圖撐寬', () => {
    expect(rules(css, /^\.graph$/).some((b) => /^(auto|scroll)$/.test(decl(b, 'overflow-x') ?? ''))).toBe(true)
    expect(rules(css, /^\.graph-split$/).some((b) => /minmax\(\s*0\s*,\s*1fr\s*\)/.test(decl(b, 'grid-template-columns') ?? ''))).toBe(true)
  })
})
