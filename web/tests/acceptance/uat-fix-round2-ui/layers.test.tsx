// @vitest-environment jsdom
/**
 * F-32：1024 以下往下捲，畫布裡浮著的東西要從最上方選單列下面經過；選單打開時蓋得住畫布。
 * jsdom 不能捲，改驗「堆疊順序」：每個浮在畫布上的元素，在整頁的層級都低於選單列。
 * 用提高選單列或讓整個畫布自成一層都可以。要靠瀏覽器截圖確認：375、768、1024 實際捲動時的樣子。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, editorBackend, openEditor, resetEnv, skeleton, teardown, waitFor } from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { cascaded, value } from './css'

beforeEach(() => { resetEnv(); mockLayout(); localStorage.clear() })
afterEach(() => { cleanup(); teardown(); restoreLayout() })

/** 元素落在整頁的哪一層：從外往內第一個「自成一層」的祖先決定；都沒有回 -1（一般內容） */
function layer(el: Element, width: number): number {
  const chain: Element[] = []
  for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n)
  let positionedSeen = false
  for (const n of chain) {
    const s = cascaded(n, width)
    const pos = s.position
    const positioned = !!pos && pos !== 'static'
    const parent = n.parentElement ? cascaded(n.parentElement, width).display : undefined
    const z = value(s['z-index'])
    if ((positioned || /flex|grid/.test(parent ?? '')) && z && z !== 'auto') return Number(z)
    const own =
      pos === 'fixed' || pos === 'sticky' || s.isolation === 'isolate' ||
      (!!s.transform && s.transform !== 'none') || (!!s.filter && s.filter !== 'none') ||
      (s.opacity !== undefined && Number(s.opacity) < 1) || /paint|layout|strict|content/.test(s.contain ?? '') || !!s['will-change']
    if (own) return 0
    positionedSeen ||= positioned
  }
  return positionedSeen ? 0 : -1
}

const WIDTHS = [375, 768, 1024]
const FLOATING = ['.coach', '.zfnote', '.cmenu', '.menu-line', '.edel', '.dropmsg', '.cvfade', '.zfhint', '.drtab', '.empty-hint']

function add(into: string, html: string) {
  const host = document.querySelector(into)!
  host.insertAdjacentHTML('beforeend', html)
}
/** 真的編輯頁，再把要操作才會出現的浮層照它們實際的位置補進去 */
async function open() {
  editorBackend()
  await openEditor()
  await waitFor(() => expect(document.querySelector('.coach')).not.toBeNull())
  add('.canvas-wrap', '<div class="zfnote">縮小檢視中</div><div class="cmenu">接上新節點</div><svg class="menu-line"></svg><div class="dropmsg">放開就新增</div><p class="zfhint">已移動畫面</p>')
  add('.canvas-wrap .react-flow', '<button class="edel">移除連線</button>')
  add('.canvas-area', '<button class="drtab">面板</button><div class="empty-hint card">怎麼進入</div>')
}
const shown = (el: Element, width: number) => {
  for (let n: Element | null = el; n; n = n.parentElement) if (cascaded(n, width).display === 'none') return false
  return true
}

describe.each(WIDTHS)('%i 寬', (w) => {
  it.each([false, true])('選單打開=%s：畫布裡浮著的東西都在選單列下面', async (opened) => {
    await open()
    const top = document.querySelector('header.top')!
    ;(top.querySelector('details.menu') as HTMLDetailsElement).open = opened
    expect(cascaded(top, w).position, '前置條件：選單列固定在上方').toBe('sticky')
    const nav = layer(top, w)
    expect(nav).toBeGreaterThan(0)
    const over: string[] = []
    let checked = 0
    for (const sel of FLOATING) {
      for (const el of document.querySelectorAll(`.editor ${sel}`)) {
        if (!shown(el, w)) continue
        checked++
        if (layer(el, w) >= nav) over.push(`${sel}（層 ${layer(el, w)}，選單列 ${nav}）`)
      }
    }
    expect(checked, '前置條件：有東西可驗').toBeGreaterThan(5)
    expect(over, '這些會蓋在選單列上').toEqual([])
  })
})

it('空白草稿的「客戶怎麼進入」卡片也在選單列下面', async () => {
  editorBackend({ def: skeleton() })
  await openEditor()
  const hint = await waitFor(() => {
    const el = document.querySelector('.empty-hint')!
    expect(el).not.toBeNull()
    return el
  })
  for (const w of WIDTHS) expect(layer(hint, w), `${w}`).toBeLessThan(layer(document.querySelector('header.top')!, w))
})

it('對話框的遮罩仍蓋得住選單列', async () => {
  await open()
  document.body.insertAdjacentHTML('beforeend', '<div class="dlg-overlay"></div>')
  for (const w of WIDTHS) {
    expect(layer(document.querySelector('.dlg-overlay')!, w)).toBeGreaterThan(layer(document.querySelector('header.top')!, w))
  }
})
