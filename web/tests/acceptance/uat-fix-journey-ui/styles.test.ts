// @vitest-environment jsdom
/**
 * app.css 的其他列（docs/ui/uat-fix-v0.5.0.md 2.1）：F-3、F-18、F-16、F-19、F-21、F-23、B-12、A-11、.au-usedby。
 * jsdom 不排版：整頁有沒有水平捲動量不出來，這裡驗讓它成立的那幾條規則在各斷點下有沒有生效；實際寬度由 uat 量。
 */
import { describe, expect, it } from 'vitest'
import { appCss, mount, rules, styleOf } from './css'

const WIDTHS = [375, 640, 641, 768, 1024, 1025, 1440]
const WIDE = [641, 768, 1024, 1440]
const td = (cls: string, inner = '陳小美') => `<table class="${cls}"><tbody><tr><td data-t>${inner}</td></tr></tbody></table>`

describe('F-3、F-18：同一列的第一行對齊基線', () => {
  it.each(['stack au-list', 'stack jlist', 'stack enr', 'stack ex-list', 'stack', 'stack idt plain', 'stack rv-diff'])('table.%s 的格子：641px 以上 baseline', (cls) => {
    for (const w of WIDE) expect(styleOf(mount(td(cls)), w)['vertical-align'], `${w}`).toBe('baseline')
  })
  it.each(['stack sup-list', 'stack sup-list sup-imp', 'stack sup-list can'])('table.%s 刻意靠上的不動', (cls) => {
    for (const w of WIDE) expect(styleOf(mount(td(cls)), w)['vertical-align'], `${w}`).toBe('top')
  })
  it('對話框裡的表格照舊垂直置中', () => {
    const el = mount(`<div class="dlg" role="dialog">${td('stack')}</div>`)
    const before = styleOf(el, 1440)['vertical-align']
    expect(before).toBe('middle')
  })
  it('受眾列表的人數外層是 block（inline-block 會用自己的底線當基線）', () => {
    for (const w of WIDTHS) expect(styleOf(mount('<span class="au-cell" data-t>1,248 人</span>'), w).display, `${w}`).toBe('block')
  })
})

describe('F-16：旅程進度清單的篩選列與清單', () => {
  const form = (w: number, sel = 'form') =>
    styleOf(
      mount(`<form class="search card" ${sel === 'form' ? 'data-t' : ''}><div class="field" ${sel === 'field' ? 'data-t' : ''}><select></select></div><button class="btn">查詢</button></form>`),
      w,
    )
  it.each([375, 640])('%i：直排、不換欄、跟卡片一樣寬', (w) => {
    expect(form(w)).toMatchObject({ 'flex-direction': 'column', 'flex-wrap': 'nowrap', 'align-items': 'stretch' })
  })
  it.each(WIDE)('%i：照舊是橫排', (w) => {
    expect(form(w)['flex-direction']).toBeUndefined()
    expect(form(w)['flex-wrap']).toBe('wrap')
  })
  it.each(WIDTHS)('%i：欄位可以縮到比最長的選項窄', (w) => {
    expect(form(w, 'field')['min-width']).toBe('0')
  })
  it.each(WIDTHS)('%i：篩選卡跟清單卡距離 16px', (w) => {
    expect(form(w)['margin-bottom']).toBe('var(--space-4)')
  })
  const table = (pick: 'th' | 'td', w: number) =>
    styleOf(
      mount(`<table class="stack"><thead><tr><th ${pick === 'th' ? 'data-t' : ''}>目前在哪一步</th></tr></thead><tbody><tr><td ${pick === 'td' ? 'data-t' : ''}><span>王小明</span><span class="cust-sub">M001</span></td></tr></tbody></table>`),
      w,
    )
  // .cust-sub 要是格子的直接子元素
  it.each(WIDE)('%i：客戶欄至少 7em、欄名不折行', (w) => {
    expect(table('td', w)['min-width']).toBe('7em')
    expect(table('th', w)['white-space']).toBe('nowrap')
  })
  it('375 卡片式排法不套 7em', () => {
    expect(table('td', 375)['min-width']).toBeUndefined()
  })
})

describe('F-19：最後一行不留一、兩個字', () => {
  const wrap = (html: string, w = 1440) => styleOf(mount(html), w)['text-wrap']
  it('整站 pretty', () => {
    const body = rules.filter((r) => r.selector === 'body' && !r.media).map((r) => r.body).join(';')
    expect(body).toMatch(/text-wrap:\s*pretty/)
  })
  it.each([
    ['h1', '<h1 data-t>標題</h1>'],
    ['h2', '<h2 data-t>標題</h2>'],
    ['h3', '<h3 data-t>標題</h3>'],
    ['h4', '<h4 data-t>標題</h4>'],
    ['表格的格子', td('stack')],
    ['右欄的大字提示', '<div class="ct-n"><strong class="none" data-t>還不知道</strong></div>'],
    ['匯出紀錄第三欄的小字', '<table class="stack ex-list"><tbody><tr><td></td><td></td><td><small data-t>x</small></td></tr></tbody></table>'],
    ['匯出紀錄第四欄的小字', '<table class="stack ex-list"><tbody><tr><td></td><td></td><td></td><td><small data-t>x</small></td></tr></tbody></table>'],
  ])('%s 平均分行', (_n, html) => {
    for (const w of [375, 1440]) expect(wrap(html, w), `${w}`).toBe('balance')
  })
  it('旅程名稱 .h1-nm：自己一塊、最寬 100%、平均分行', () => {
    expect(styleOf(mount('<h1><span class="h1-nm" data-t>名稱</span></h1>'), 375)).toMatchObject({ display: 'inline-block', 'max-width': '100%', 'text-wrap': 'balance' })
  })
  it('匯出紀錄人數欄的小字、受眾說明維持 pretty（平均分行會把數字跟單位拆開）', () => {
    expect(wrap('<table class="stack ex-list"><tbody><tr><td></td><td><small data-t>1,248 人</small></td></tr></tbody></table>')).toBe('pretty')
    expect(wrap('<table><tbody><tr><td><span class="au-sub" data-t>至少 3 次</span></td></tr></tbody></table>')).toBe('pretty')
  })
})

describe('替表單類先放的樣式', () => {
  const label = '<fieldset class="sup-cols"><div><label data-t><input type="radio"><b>email</b><span>a@b.c</span></label></div></fieldset>'
  it.each([641, 768, 1024, 1440])('%i：.sup-cols 欄寬', (w) => {
    expect(styleOf(mount(label), w)['grid-template-columns']).toBe('auto minmax(96px, 9fr) minmax(0, 11fr)')
  })
  it('375：.sup-cols 照 640px 以下原本的排法（不是寬版那組）', () => {
    expect(styleOf(mount(label), 375)['grid-template-columns']).not.toBe('auto minmax(96px, 9fr) minmax(0, 11fr)')
  })
  it('.au-say .gap 不拆行（【】不拆成兩行）', () => {
    for (const w of WIDTHS) expect(styleOf(mount('<p class="au-say"><span class="gap" data-t>【還沒填】</span></p>'), w)['white-space'], `${w}`).toBe('nowrap')
  })
  it('.au-usedby 上方距離', () => {
    for (const w of WIDTHS) expect(styleOf(mount('<div class="au-usedby" data-t></div>'), w)['margin-top'], `${w}`).toBe('var(--space-5)')
  })
})

describe('F-23：等待批數徽章', () => {
  const badge = (w: number) =>
    styleOf(mount('<div class="shell rail"><nav class="nav"><ul><li><a class="rl"><span class="nl-text">等待放行</span><span class="nav-cnt" data-t>2</span></a></li></ul></nav></div>'), w)
  it.each([1025, 1440])('%i（圖示軌）：疊在右上角', (w) => {
    expect(badge(w).position).toBe('absolute')
  })
  it.each([375, 768, 1024])('%i：不疊在右上角，回到「等待放行」那一行', (w) => {
    expect(badge(w).position).toBeUndefined()
    expect(badge(w).top).toBeUndefined()
  })
})

describe('B-12：麵包屑的「/」跟在前一項後面', () => {
  it('分隔符改掛在不是最後一項的後面，讀屏不唸', () => {
    const after = rules.filter((r) => r.selector === '.crumbs li:not(:last-child)::after' && !r.media).map((r) => r.body).join(';')
    expect(after).toMatch(/content:\s*"\/"\s*\/\s*""/)
    expect(after).toMatch(/margin-left:\s*var\(--space-2\)/)
    expect(appCss).not.toMatch(/\.crumbs li \+ li::before/)
  })
})

describe('F-11：沒接的出口是黃底，前面不加「・」', () => {
  it('前一項的分隔點拿掉、黃底左右留白', () => {
    const before = rules.filter((r) => r.selector === '.meta2 li:has(+ .status-warn)::after').map((r) => r.body).join(';')
    expect(before).toMatch(/content:\s*""/)
    expect(styleOf(mount('<ul class="meta2"><li class="status-warn" data-t>x</li></ul>'), 375).padding).toBe('0 var(--space-2)')
  })
})
