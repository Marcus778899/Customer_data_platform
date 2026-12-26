// @vitest-environment jsdom
/**
 * canvas-card-ui：縮放列改圖示（兩種圖同一套、報讀名稱不變）；旅程頁「退回」紅色外框，跟審核頁一致（驗收條件 5）。
 * 圖示規格：Lucide minus、plus、maximize、move-horizontal（audience-surge.md「追認」）；唯讀圖沒有「符合寬度」鈕。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import { editorBackend, openEditor, resetEnv, smallDef, teardown, waitFor } from '../journey-canvas-ui/fixtures'
import { mockLayout, restoreLayout } from '../canvas-fit-fix/fixtures'
import { openJourney as openReadonly, openTrace, resetEnv as resetReadonly, teardown as teardownReadonly } from '../trace-branch-ui/fixtures'
import { mockGraphWidth, restoreGraphWidth } from '../node-card-unify/helpers'
import { WANG, mustAction, openJourney as openPending, start, REVIEW_PATH, journeyBackend } from '../journey-review-ui/fixtures'

const zoomButtons = (names: string[]) => {
  const bar = screen.getByRole('group', { name: '縮放' })
  return names.map((name) => within(bar).getByRole('button', { name }))
}
/** 每個鈕只有一個裝飾用 svg、沒有文字符號；回傳各鈕圖形 */
function icons(names: string[]): string[] {
  return zoomButtons(names).map((b, i) => {
    expect(b.textContent?.trim(), `「${names[i]}」不再用文字`).toBe('')
    const svgs = b.querySelectorAll('svg')
    expect(svgs.length, `「${names[i]}」要有圖示`).toBe(1)
    expect(svgs[0].getAttribute('aria-hidden')).toBe('true')
    expect(svgs[0].innerHTML.length).toBeGreaterThan(0)
    return svgs[0].innerHTML
  })
}

const SHARED = ['縮小', '放大', '看全圖']

describe('縮放列', () => {
  afterEach(() => {
    cleanup()
    teardown()
    teardownReadonly()
    restoreLayout()
    restoreGraphWidth()
  })

  async function editorIcons(names: string[]) {
    resetEnv()
    mockLayout()
    editorBackend({ def: smallDef(), revision: 1 })
    await openEditor()
    await waitFor(() => expect(screen.getByRole('group', { name: '縮放' })).toBeTruthy())
    return icons(names)
  }
  async function readonlyIcons(open: () => unknown) {
    resetReadonly()
    mockGraphWidth()
    open()
    await waitFor(() => expect(screen.getByRole('group', { name: '縮放' })).toBeTruthy())
    return icons(SHARED)
  }

  it('編輯畫布：四個鈕都是圖示、四個圖不同，名稱不變', async () => {
    const got = await editorIcons([...SHARED, '符合寬度'])
    expect(new Set(got).size).toBe(4)
  })

  it.each([
    ['旅程頁', () => openReadonly()],
    ['軌跡頁', () => openTrace()],
  ])('%s：縮小、放大、看全圖的圖示與編輯畫布同一套', async (_, open) => {
    const editor = await editorIcons(SHARED)
    cleanup()
    teardown()
    restoreLayout()
    expect(await readonlyIcons(open)).toEqual(editor)
  })
})

describe('「退回」紅色外框', () => {
  beforeEach(() => resetReadonly())
  afterEach(() => {
    cleanup()
    teardownReadonly()
  })

  it('旅程頁的「退回」是 danger 外框（不是實心），樣式與審核頁同一個', async () => {
    await openPending({ me: WANG, kind: 'pending' })
    const onJourney = (await mustAction('退回')).className.split(/\s+/).sort()
    expect(onJourney).toContain('danger')
    expect(onJourney).not.toContain('danger-solid')
    expect(onJourney).not.toContain('secondary')
    cleanup()
    journeyBackend({ me: WANG, kind: 'pending' })
    start(REVIEW_PATH)
    await screen.findByRole('button', { name: '退回' })
    expect(screen.getByRole('button', { name: '退回' }).className.split(/\s+/).sort()).toEqual(onJourney)
  })
})
