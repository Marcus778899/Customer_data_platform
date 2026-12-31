// @vitest-environment jsdom
/** A2：條件步驟用到受眾時的說明。受眾數 × 名稱取得到幾個 × 出口；期望值由 expected() 依規格推算。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import { resetEnv, teardown } from '../trace-branch-ui/fixtures'
import { problem } from '../journey-customer-ui/fixtures'
import { API } from '../trace-branch-ui/fixtures'
import { mainText, norm, open, scene, stepItem, stepList } from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

interface Aud { id: string; name: string | null; member: boolean }
const aud = (n: number, name: string | null, member: boolean): Aud => ({ id: `01JD9SEGMENT000000000000${String(n).padStart(2, '0')}`, name, member })
const X = (member: boolean, named = true) => aud(1, named ? '高消費客戶' : null, member)
const Y = (member: boolean, named = true) => aud(2, named ? '沉睡客戶' : null, member)
const Z = (member: boolean, named = true) => aud(3, named ? 'VIP 名單' : null, member)

const GROUPS: [string, Aud[]][] = [
  ['一個、在、有名稱', [X(true)]],
  ['一個、不在、有名稱', [X(false)]],
  ['一個、取不到', [X(true, false)]],
  ['兩個都有', [X(true), Y(false)]],
  ['兩個都有（都不在）', [X(false), Y(false)]],
  ['兩個、第一個取不到', [X(true, false), Y(false)]],
  ['兩個、第二個取不到', [X(false), Y(true, false)]],
  ['兩個都取不到', [X(true, false), Y(false, false)]],
  ['三個都有', [X(true), Y(false), Z(true)]],
  ['三個、中間取不到', [X(true), Y(false, false), Z(false)]],
  ['三個、兩個取不到', [X(true, false), Y(false, false), Z(true)]],
  ['三個都取不到', [X(true, false), Y(false, false), Z(true, false)]],
]
const OUTS: (string | null)[] = ['yes', 'no', 'next', null]

function expected(list: Aud[], out: string | null): string {
  const named = list.filter((a) => a.name !== null)
  const facts = named.map((a) => `${a.member ? '在' : '不在'}「${a.name}」裡`)
  const way = out === 'yes' ? '整個條件的結果是走「是」。' : out === 'no' ? '整個條件的結果是走「否」。' : ''
  if (!facts.length) return way
  const missing = named.length < list.length ? '另外有受眾的名稱讀不到。' : ''
  return `判斷時他${facts.join('、')}。${way}${missing}`
}

const condScene = (list: Aud[], out: string | null) =>
  scene({
    steps: [{
      key: 'cond', at: '2026-10-18T02:00:00Z', name: '分流判斷', type: 'ConditionNode',
      over: { out_port: out, evaluated: { segment_memberships: Object.fromEntries(list.map((a) => [a.id, a.member])) } },
    }],
  })
const defWith = (list: Aud[], config: Record<string, unknown> = {}) => ({
  config: { cond: config },
  audiences: list.filter((x) => x.name !== null).map((x) => ({ segment_id: x.id, name: x.name, version: 1 })),
})
/** 步驟裡的段落：說明（沒有就沒這段）＋時間 */
const paragraphs = () => [...stepItem('分流判斷').querySelectorAll('p')].map(norm)
function expectDesc(want: string) {
  const p = paragraphs()
  if (want) {
    expect(p).toHaveLength(2)
    expect(p[0]).toBe(want)
  } else expect(p, '沒有受眾名稱也沒有走向：不寫說明').toHaveLength(1)
}

describe.each(GROUPS)('受眾：%s', (_name, list) => {
  it.each(OUTS)('out_port=%s', async (out) => {
    await open(condScene(list, out).detail, {}, defWith(list))
    expectDesc(expected(list, out))
    expect(mainText()).not.toContain('01JD9SEGMENT')
    expect(mainText()).not.toContain('條件指定的受眾')
  })
})

describe('受眾：其他情況', () => {
  it('同一個受眾在條件裡出現兩次只列一次', async () => {
    const list = [X(true), Y(false)]
    const leaf = (id: string, member: boolean) => ({ segment_id: id, operator: member ? 'IN' : 'NOT_IN' })
    const config = { condition: { operator: 'OR', conditions: [leaf(list[0].id, true), leaf(list[1].id, false), leaf(list[0].id, false)] } }
    await open(condScene(list, 'no').detail, {}, defWith(list, config))
    expectDesc(expected(list, 'no'))
    expect(norm(stepItem('分流判斷')).split('高消費客戶')).toHaveLength(2)
  })

  it('旅程定義讀不到：名稱全部取不到，只寫整個條件的結果', async () => {
    const list = [X(true), Y(false)]
    await open(condScene(list, 'no').detail, { [`GET ${API}/versions/3`]: () => problem(500, 'INTERNAL_ERROR') })
    await stepList()
    expectDesc('整個條件的結果是走「否」。')
  })

  it('沒有用到受眾的條件步驟：照舊不寫說明', async () => {
    await open(condScene([], 'yes').detail)
    expectDesc('')
  })
})
