// @vitest-environment jsdom
/**
 * canvas-audience-ui（architect 審查「要改」第 4 項）：API 建立的多入口旅程互換進入方式，節點 ID 不可重複。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  NAME, SEG, audNode, byType, cleanup, eventNode, journey, open, openNode, pickAudience, radio, resetEnv, selectNode,
  teardown, userEvent, waitFor, waitForPut,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

describe('多入口旅程互換進入方式', () => {
  it('受眾換事件 → 事件換受眾 → 第一個換回受眾：存檔的節點 ID 不重複，兩個入口的內容都還在', async () => {
    const d = journey(audNode({ debounce: 'P2D' }, '甲入口'))
    d.nodes.push({ ...eventNode(), name: '乙入口' })
    d.nodes[0].outputs = { next: ['aud_1', 'src_1'] }
    const ed = open(d)

    await openNode('甲入口')
    await userEvent.click(radio('做了某件事'))
    await waitFor(() => expect(radio('做了某件事').checked).toBe(true))

    await selectNode('乙入口')
    await userEvent.click(radio('進入某個受眾'))
    await pickAudience('哪個受眾', NAME.vip)

    await selectNode('甲入口')
    await userEvent.click(radio('進入某個受眾'))
    await waitFor(() => expect(radio('進入某個受眾').checked).toBe(true))

    const put = await waitForPut((b) => byType(b.definition, 'AudienceSourceNode').length === 2, ed)
    const { nodes } = put.definition
    const ids = nodes.map((n) => n.id)
    expect(new Set(ids).size, `節點 ID 重複：${ids.join('、')}`).toBe(ids.length)

    const entries = byType(put.definition, 'AudienceSourceNode')
    const first = entries.find((n) => n.name === '甲入口')!
    const second = entries.find((n) => n.name === '乙入口')!
    expect(first.config).toMatchObject({ segment_id: SEG.value, debounce: 'P2D' })
    expect(second.config).toMatchObject({ segment_id: SEG.vip })
    expect(first.outputs.next).toBe('wait_1')
    expect(second.outputs.next).toBe('wait_1')
    expect([...(nodes[0].outputs.next as string[])].sort()).toEqual([first.id, second.id].sort())
  })
})
