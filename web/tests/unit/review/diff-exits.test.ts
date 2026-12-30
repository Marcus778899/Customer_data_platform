// 下一步的比對與寫法（review-diff.md 2.2、3.2、3.3；窮舉表同驗收測試 exits）
import { describe, expect, it } from 'vitest'
import type { JourneyNode } from '../../../src/api/types'
import { exitRows, nextSteps, type ExitCell } from '../../../src/pages/review/diffExits'
import { cleanNode } from '../../../src/pages/review/diffSettings'

const node = (id: string, type: string, outputs: unknown = {}, config: Record<string, unknown> = {}, name: string | null = id) =>
  cleanNode({ id, type, name, config, outputs } as unknown as JourneyNode)
const targets = [node('a', 'EndNode', {}, {}, '信'), node('a2', 'EndNode', {}, {}, '信'), node('b', 'EndNode'), node('s', 'EndNode')]
const send = (outputs: unknown) => node('x', 'SendMessageNode', outputs)
const wait = (next: unknown) => node('x', 'WaitDelayNode', { next }, { duration: 'PT1H' })
const waitEv = (timeout: string | null, outputs: unknown) => node('x', 'WaitForEventNode', outputs, { timeout })
const write = (c: ExitCell) => `${c.say ?? ''}${c.another ? '另一個' : ''}${c.name === undefined ? '' : `「${c.name}」`}`
const run = (a: JourneyNode, b: JourneyNode) =>
  exitRows([a, ...targets], [b, ...targets]).map((r) => [r.port, write(r.before), write(r.after)])
const FOLLOW = '沒有另外接，跟「送出後」一樣，走'

describe('2.2 算不算換', () => {
  it.each([
    ['接同一個', wait('a'), wait('a')],
    ['字串＝只有一個的陣列', wait('a'), wait(['a'])],
    ['沒寫＝null', send({ sent: 'a' }), send({ sent: 'a', skipped: null })],
    ['沒寫＝空字串', send({ sent: 'a' }), send({ sent: 'a', skipped: '' })],
    ['沒寫＝空陣列', send({ sent: 'a' }), send({ sent: 'a', skipped: [] })],
    ['沒有這個情況→沒接', waitEv(null, { occurred: 'a' }), waitEv('P1D', { occurred: 'a' })],
    ['有這個情況→沒有', waitEv('P1D', { occurred: 'a', timeout: 'b' }), waitEv(null, { occurred: 'a' })],
    ['舊連線不看', send({ sent: 'a', next: 'b' }), send({ sent: 'a', next: 's' })],
    ['換成開始節點', wait('a'), node('x', 'StartNode', { next: 'b' })],
  ])('不算：%s', (_t, a, b) => expect(run(a, b)).toEqual([]))

  it('新增的節點不在這張表', () => expect(exitRows(targets, [wait('a'), ...targets])).toEqual([]))
})

describe('3.3 怎麼寫', () => {
  it.each([
    ['接 A → 接 B', wait('a'), wait('b'), '等完之後', '「信」', '「b」'],
    ['接同名的另一個', wait('a'), wait('a2'), '等完之後', '「信」', '另一個「信」'],
    ['沒接 → 接 B', send({ sent: 'b' }), send({ sent: 'b', skipped: 's' }), '被略過時', `${FOLLOW}「b」`, '「s」'],
    ['沒接 → 接同名的另一個', send({ sent: 'a' }), send({ sent: 'a', skipped: 'a2' }), '被略過時', `${FOLLOW}「信」`, '另一個「信」'],
    ['沒接 → 明接同一個', send({ sent: 'a' }), send({ sent: 'a', skipped: 'a' }), '被略過時', `${FOLLOW}「信」`, '「信」'],
    ['接 A → 沒接，走同名的另一個', send({ sent: 'a2', skipped: 'a' }), send({ sent: 'a2' }), '被略過時', '「信」', `${FOLLOW}另一個「信」`],
    ['接 A → 沒接，本來就走同一個', send({ sent: 'a', skipped: 'a' }), send({ sent: 'a' }), '被略過時', '「信」', `${FOLLOW}「信」`],
    ['沒有這個情況', waitEv(null, { occurred: 'a' }), waitEv('P1D', { occurred: 'a', timeout: 'a2' }), '逾時沒等到', '這次才有', '「信」'],
    ['必填出口沒接（API 舊資料）', wait(null), wait('b'), '等完之後', '—', '「b」'],
  ])('%s', (_t, a, b, port, before, after) => expect(run(a, b)).toEqual([[port, before, after]]))

  it('從開始節點換掉：照看', () => expect(run(node('x', 'StartNode', { next: 'a' }), wait('b'))).toEqual([['等完之後', '「信」', '「b」']]))

  it('A/B 用組名原字（含括號）；沒有組名寫第 N 組；variants 裡的怪值不會壞', () => {
    const variants = [null, { port: 'v1', label: 'B 組（八折）' }, { port: 'v2', label: 5 }]
    const split = (to: string) => node('x', 'SplitTestNode', { v1: to, v2: to }, { variants })
    expect(run(split('a'), split('b')).map((r) => r[0])).toEqual(['B 組（八折）', '第 2 組'])
  })
})

describe('3.2 新增節點的下一步', () => {
  const names = (n: JourneyNode) => nextSteps(n, [n, ...targets]).map((s) => `${s.port}：${s.name}`)
  it.each(['StartNode', 'EndNode', 'GoalNode', 'ExitNode'])('%s 不寫', (type) => expect(names(node('x', type, { next: 'a' }))).toEqual([]))
  it('照出口順序、只寫接了的', () => {
    expect(names(send({ skipped: 'b', sent: 'a' }))).toEqual(['送出後：信', '被略過時：b'])
    expect(names(send({ sent: 'a' }))).toEqual(['送出後：信'])
    expect(names(wait('沒有這個節點'))).toEqual([])
  })
})
