// @vitest-environment jsdom
/** 查不到定義的欄位：型別由原值推測，清空或換比較後重填，存下的型別要跟原本一致。 */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { CondLeafFields } from '../../../src/canvas/CondLeafFields'
import { CanvasDictContext } from '../../../src/canvas/dictionary'
import type { Dictionary } from '../../../src/audience/useDictionary'

afterEach(cleanup)

type Leaf = { field: string; operator: string; value?: unknown }
const dict = { fields: [], events: [] } as unknown as Dictionary

function mount(initial: Leaf) {
  const saved: Leaf[] = [initial]
  function Row() {
    const [leaf, setLeaf] = useState(initial)
    return (
      <CondLeafFields
        leaf={leaf}
        entry={[]}
        labels={{ field: '欄位', operator: '比較', value: '值' }}
        onChange={(l) => {
          saved.push(l)
          setLeaf(l)
        }}
      />
    )
  }
  render(
    <CanvasDictContext.Provider value={{ dict, isAdmin: false }}>
      <Row />
    </CanvasDictContext.Provider>,
  )
  return () => saved.at(-1)!
}
const op = (value: string) => userEvent.selectOptions(screen.getByLabelText('比較'), value)
const retype = async (text: string) => {
  await userEvent.clear(screen.getByLabelText('值'))
  await userEvent.type(screen.getByLabelText('值'), text)
}

describe('未登記欄位重填', () => {
  it('是或否：改成有填再改回「否」仍存布林', async () => {
    const last = mount({ field: 'x', operator: 'EQ', value: true })
    await op('IS_NOT_NULL')
    await op('FALSE')
    expect(last()).toEqual({ field: 'x', operator: 'EQ', value: false })
  })
  it('數字清單：清空重打仍存數字', async () => {
    const last = mount({ field: 'x', operator: 'IN', value: [1, 2] })
    await retype('3,4')
    expect(last().value).toEqual([3, 4])
  })
  it('包含的值原本是數字：清空重打仍存數字', async () => {
    const last = mount({ field: 'x', operator: 'CONTAINS', value: 5 })
    await retype('6')
    expect(last().value).toBe(6)
  })
  it.each([
    ['文字', '500', '600'],
    ['日期字串', '2026-01-01', '2026-02-01'],
  ])('%s：清空重打仍存文字', async (_n, before, after) => {
    const last = mount({ field: 'x', operator: 'EQ', value: before })
    await retype(after)
    expect(last().value).toBe(after)
  })
})
