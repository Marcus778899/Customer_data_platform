// @vitest-environment jsdom
/**
 * 回歸（仲裁 canvas-dictionary-ui.ruling.md「查證時發現的實作問題」）；驗收條件 3：畫面顯示的跟實際存的一致。
 * 未登記的欄位原本存的是數字：清空後重打仍存 number（journeys.md §4「比較語意」：500 與 "500" 不相等），
 * 打 1,000 要看到「要填數字」、不寫入草稿（journey-builder.md「數字驗證錯誤」）。條件節點與旅程設定的退出屬性各跑一次。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  backendFor, cleanup, def, leaf, openEditor, openSheet, ready, resetEnv, saveDraftNow, screen, select, sleep, teardown, userEvent, waitFor,
  type Leaf,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const FIELD = 'referrer'

interface Spot {
  value: () => HTMLInputElement
  operator: () => string
  /** 草稿裡這一列現在的樣子（按儲存草稿後） */
  saved: () => Promise<Leaf>
}

const SPOTS: Array<[name: string, open: () => Promise<Spot>]> = [
  ['條件節點', async () => {
    const s = await openSheet('cond', leaf(FIELD, 'EQ', 500))
    return {
      value: () => s.row().querySelector<HTMLInputElement>('[aria-label="值"]')!,
      operator: () => select(s.row().querySelector<HTMLElement>('[aria-label="比較"]')!).value,
      saved: async () => (await s.saved())!,
    }
  }],
  ['退出屬性', async () => {
    const ed = backendFor(def({ settings: { global_exit: { on_match: 'EXITED', conditions: [leaf(FIELD, 'EQ', 500)] } } }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4)
    return {
      value: () => screen.getByLabelText('退出值 1') as HTMLInputElement,
      operator: () => select(screen.getByLabelText('退出比較 1')).value,
      saved: async () => {
        await saveDraftNow()
        await sleep(150)
        return (ed.state.definition.settings.global_exit as { conditions: Leaf[] }).conditions[0]
      },
    }
  }],
]

describe.each(SPOTS)('%s：未登記的數字欄位', (_name, open) => {
  const start = async () => {
    const spot = await open()
    await waitFor(() => expect(spot.value().value).toBe('500'))
    expect(spot.operator()).toBe('EQ')
    return spot
  }

  it('清空後重打 600：存數字 600，不是文字', async () => {
    const spot = await start()
    await userEvent.clear(spot.value())
    await userEvent.type(spot.value(), '600')
    expect(spot.value().value).toBe('600')
    expect(spot.operator()).toBe('EQ')
    expect(await spot.saved()).toEqual(leaf(FIELD, 'EQ', 600))
  })

  it('清空後打 1,000：顯示「要填數字」，不寫進草稿', async () => {
    const spot = await start()
    await userEvent.clear(spot.value())
    await userEvent.type(spot.value(), '1,000')
    expect(spot.value().value).toBe('1,000')
    await waitFor(() => expect(document.body.textContent).toContain('要填數字'))
    const got = await spot.saved()
    expect(got.field).toBe(FIELD)
    expect(got.value).toBeUndefined()
  })
})
