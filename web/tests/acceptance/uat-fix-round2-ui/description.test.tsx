// @vitest-environment jsdom
/**
 * F-33：旅程頁「說明」保留換行；很長、沒有空白的字串照樣折行；沒有換行的說明畫面不變。
 * 要靠瀏覽器截圖確認：375 的長字串沒有撐出水平捲動。
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openJourney, resetEnv, teardown } from '../trace-branch-ui/fixtures'
import { inherited } from './css'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const WIDTHS = [375, 1440]
async function open(description: string | null) {
  openJourney({}, undefined, { description })
  await screen.findByRole('heading', { level: 1 })
}
const card = async () => (await screen.findByRole('heading', { name: '說明' })).parentElement!
/** 說明裡的文字，<br> 與區塊分段算換行 */
function lines(el: HTMLElement): string {
  const clone = el.cloneNode(true) as HTMLElement
  clone.querySelector('h2')!.remove()
  clone.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
  const blocks = [...clone.querySelectorAll('p, div')].filter((x) => !x.querySelector('p, div'))
  return blocks.length > 1 ? blocks.map((x) => x.textContent).join('\n') : (clone.textContent ?? '')
}
const wraps = (el: Element, w: number) =>
  /anywhere|break-word/.test(inherited(el, 'overflow-wrap', w) ?? '') || /break-all|break-word/.test(inherited(el, 'word-break', w) ?? '')

describe('旅程頁的說明', () => {
  const MULTI = '第一行：對象\n第二行：時機\n\n空一行之後'

  it.each([['\\n', MULTI], ['\\r\\n', MULTI.replace(/\n/g, '\r\n')]])('多行（%s）：換行看得到', async (_n, text) => {
    await open(text)
    const box = await card()
    const p = box.querySelector('h2 + *') as HTMLElement
    const byBreaks = lines(box).split('\n').map((s) => s.trim()).filter(Boolean)
    expect(byBreaks).toEqual(MULTI.split('\n').filter(Boolean))
    const elements = !!box.querySelector('br') || box.querySelectorAll('p').length > 1
    for (const w of WIDTHS) {
      expect(elements || /^(pre-line|pre-wrap|break-spaces)/.test(inherited(p, 'white-space', w) ?? ''), `${w}：換行被吃掉`).toBe(true)
    }
  })

  it.each([
    ['很長沒有空白', 'A'.repeat(400)],
    ['換行＋很長沒有空白', `開頭\n${'https://example.com/'.repeat(20)}`],
  ])('%s：照樣折行', async (_n, text) => {
    await open(text)
    const p = (await card()).querySelector('h2 + *')!
    for (const w of WIDTHS) {
      expect(wraps(p, w), `${w}`).toBe(true)
      expect(inherited(p, 'white-space', w) ?? 'normal', `${w}`).not.toMatch(/^(pre|nowrap)$/)
    }
  })

  it('沒有換行：一段、文字原樣', async () => {
    await open('棄單 24 小時內提醒一次')
    const box = await card()
    expect(box.querySelectorAll('p')).toHaveLength(1)
    expect(box.querySelector('p')!.textContent).toBe('棄單 24 小時內提醒一次')
    expect(box.querySelector('br')).toBeNull()
  })

  it.each([null, ''])('沒有說明（%j）：沒有「說明」卡', async (text) => {
    await open(text)
    await waitFor(() => expect(document.querySelector('.react-flow__node')).not.toBeNull())
    expect(screen.queryByRole('heading', { name: '說明' })).toBeNull()
  })
})
