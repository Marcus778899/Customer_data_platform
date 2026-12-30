// @vitest-environment jsdom
/** 第一次送審（review-diff.md 第 5 節） */
import { describe, expect, it } from 'vitest'
import {
  NAME, SEG, UNUSED_FIRST, add, adv, captions, card, firstLive, heading, heads, line, lines, nd, patch, problem, rowOf, says, screen, setup,
  show, texts, leaf, all, seg,
} from './fixtures'

setup()

const withCondition = (settings: unknown = {}) =>
  add(line({ settings }), nd('cond_1', 'ConditionNode', { condition: all(seg(SEG.vip)) }, { yes: 'send_1', no: 'end_1' }, '分流'))

describe('受眾讀得到、讀不到 × 不使用的設定 × ⓪', () => {
  const CASES = [false, true].flatMap((failed) => [false, true].flatMap((unused) => [false, true].map((behind) => [failed, unused, behind] as const)))
  it.each(CASES)('讀不到 %s × 不使用的設定 %s × 已上線 %s', async (failed, unused, behind) => {
    await show({
      base: null, latest: behind ? 1 : null, draft: withCondition(unused ? { priority: 1, budget: 0, on_pause: null } : { on_pause: null }),
      pins: { [SEG.vip]: 2 },
      routes: failed ? { [`GET /api/v1/audiences/${SEG.vip}`]: () => problem(500, 'INTERNAL_ERROR') } : {},
    })
    expect(heading().textContent).toBe('這次送審的內容')
    const v = behind ? 2 : 1
    expect(says()).toEqual([...(behind ? [firstLive(1)] : []), ...(unused ? [UNUSED_FIRST] : [])])
    expect(card().querySelector('dl')).toBeNull()
    expect(captions()).toEqual(['旅程設定', '節點（6 個）'])
    expect(heads('旅程設定')).toEqual(['設定', `v${v}（這次送審）`])
    expect(heads(/^節點/)).toEqual(['節點', `v${v}（這次送審）`])
    expect(texts('旅程設定')).toEqual([['同一位客戶可以再次進入嗎？', '不限制'], ['達標事件', '沒有設定'], ['隨時退出', '沒有設定']])
    expect(adv()).toEqual(unused ? ['設定代碼：budget、priority'] : [])
    const box = document.querySelector('.msg.warn.rv-note')
    if (failed) {
      expect([...box!.querySelectorAll('p')].map((p) => p.textContent).filter((t) => t!.includes('受眾'))).toEqual(['有些受眾現在讀不到。'])
      expect(screen.getAllByRole('button', { name: /重試/ })).toHaveLength(1)
    } else expect(box).toBeNull()
    // 名稱照 A5-2：清單讀得到就寫真的名稱，版本讀不到就不寫
    expect(rowOf(/^節點/, '分流')[1].textContent).toBe(`在「${NAME.vip}」裡${failed ? '' : '（第 2 版）'}下一步是：「提醒信」否：「結束」`)
  })
})

describe('內容', () => {
  it('每個節點一列，含下一步；沒有「變更」「之前」欄、沒有下一步表', async () => {
    await show({ base: null, draft: line() })
    expect(texts('節點（5 個）')).toEqual([
      ['開始', '旅程從這裡開始'],
      ['加入購物車', '事件「放入購物車」下一步：「等待 1」'],
      ['等待 1', '等 2 天下一步：「提醒信」'],
      ['提醒信', '行銷訊息，範本 tpl・管道 a下一步：「結束」'],
      ['結束', '旅程到這裡結束'],
    ])
    expect(card().querySelector('.chg')).toBeNull()
  })

  it('有設定就照寫；描述有填才列；名稱不列', async () => {
    const settings = {
      reentry: { mode: 'COOLDOWN', cooldown: 'P30D' },
      goal: { condition: { type: 'event', event: 'order_completed' }, window: 'P7D' },
      global_exit: { conditions: [{ type: 'event', event: 'order_completed' }, { ...leaf('tier', 'EQ', 'gold'), on_match: 'GOAL_MET' }] },
    }
    await show({ base: null, draft: line({ settings, description: '第一行\n第二行' }) })
    expect(texts('旅程設定').map((r) => r[0])).toEqual(['同一位客戶可以再次進入嗎？', '達標事件', '隨時退出', '描述'])
    expect(rowOf('旅程設定', '同一位客戶可以再次進入嗎？')[1].textContent).toBe('隔一段時間才可再進入，上一次旅程結束後隔 30 天')
    expect(rowOf('旅程設定', '達標事件')[1].textContent).toBe('「完成訂單」，進入旅程後 7 天內才算')
    expect(lines(rowOf('旅程設定', '隨時退出')[1])).toEqual(['做了「完成訂單」：退出', '「會員分級」等於 gold：視為達標'])
    expect(rowOf('旅程設定', '描述')[1].textContent).toBe('第一行\n第二行')
  })

  it('目標沒接的節點不寫下一步', async () => {
    await show({ base: null, draft: patch(line(), 'wait_1', { outputs: {} }) })
    expect(rowOf(/^節點/, '等待 1')[1].textContent).toBe('等 2 天')
  })
})
