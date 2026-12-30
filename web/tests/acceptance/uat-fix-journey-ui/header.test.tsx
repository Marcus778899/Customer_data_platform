// @vitest-environment jsdom
/**
 * F-11 編輯草稿的標頭（docs/ui/uat-fix-v0.5.0.md 2.1）：<ul class="meta2"> 依序 草稿基於／最後儲存／名字／沒接的出口。
 * 發佈過、沒發佈過 × 剛建立（只有「開始」）、改過 × 有沒有名字 × 有沒有沒接的出口。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cleanup, draftBody, editorBackend, json, openEditor, ref, resetEnv, screen, skeleton, teardown, waitFor, DRAFT_PATH, type Def,
} from '../journey-canvas-ui/fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const flow = (dangling: boolean): Def => ({
  name: '棄單挽回', description: null, settings: {}, entry_node: 'start',
  nodes: [
    { id: 'start', type: 'StartNode', name: null, config: {}, outputs: { next: 'src' } },
    { id: 'src', type: 'EventSourceNode', name: '加入購物車', config: { event_name: 'cart_item_added' }, outputs: dangling ? {} : { next: 'end' } },
    { id: 'end', type: 'EndNode', name: '結束', config: {}, outputs: {} },
  ],
})

async function header(o: { published: number | null; def: Def; named: boolean }) {
  editorBackend({
    def: o.def,
    detail: { latest_version: o.published, status: o.published === null ? 'DRAFT' : 'PUBLISHED' },
    routes: {
      [`GET ${DRAFT_PATH}`]: () =>
        json(draftBody({ definition: o.def, updated_by: o.named ? ref('u1', '陳柏翰') : null })),
    },
  })
  await openEditor()
  const first = o.published === null ? '還沒發佈過' : `草稿基於 v${o.published}`
  const item = await screen.findByText(first, { selector: 'li' })
  const list = item.closest('ul')!
  expect(list.classList.contains('meta2')).toBe(true)
  return list
}
const items = (list: Element) => [...list.querySelectorAll(':scope > li')]
const SAVED = /^最後儲存 .*\d{2}:\d{2}$/

describe.each([['發佈過', 3], ['沒發佈過', null]] as const)('%s', (_p, published) => {
  describe.each([['有名字', true], ['沒有名字', false]] as const)('%s', (_n, named) => {
    it('剛建立（只有「開始」）：只寫第一項', async () => {
      const list = await header({ published, named, def: skeleton() })
      expect(items(list)).toHaveLength(1)
      expect(document.body.textContent).not.toContain('剛建立')
      expect(document.body.textContent).not.toContain('從未發佈')
    })

    it.each([['有沒接的出口', true], ['出口都接了', false]] as const)('改過、%s', async (_d, dangling) => {
      const list = await header({ published, named, def: flow(dangling) })
      await waitFor(() => expect(items(list).length).toBeGreaterThan(1))
      const got = items(list)
      const texts = got.map((li) => li.textContent ?? '')
      const want = [published === null ? '還沒發佈過' : 'v', SAVED, ...(named ? ['陳柏翰'] : []), ...(dangling ? ['還有 1 個出口沒接下一步'] : [])]
      expect(texts).toHaveLength(want.length)
      expect(texts[1]).toMatch(SAVED)
      if (named) expect(texts[2]).toBe('陳柏翰')
      if (dangling) expect(texts.at(-1)).toBe('還有 1 個出口沒接下一步')
      // 「・」由樣式畫，文字裡沒有
      expect(texts.join('')).not.toContain('・')
      expect(got.filter((li) => li.classList.contains('status-warn'))).toEqual(dangling ? [got.at(-1)] : [])
      expect(document.body.textContent).not.toContain('剛建立')
    })
  })
})
