// @vitest-environment jsdom
/**
 * qa FAIL 5 的回歸（驗收條件 3）：移除打錯的一列後，其他列顯示的仍是自己的比較、值與錯誤，跟草稿一致。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  and, backendFor, cleanup, def, expectSame, leaf, openEditor, openNode, ready, resetEnv, rowsIn, saveDraftNow, screen, select, shown, sleep,
  teardown, userEvent, waitFor, within, NODE_OF, type Editor, type Leaf, type Surface,
} from './fixtures'

beforeEach(resetEnv)
afterEach(() => { cleanup(); teardown() })

const childrenOf = (ed: Editor, surface: Surface) => {
  const cfg = ed.state.definition.nodes.find((n) => n.id === (surface === 'filter' ? 'src_1' : 'cond_1'))!.config as Record<string, { children?: Leaf[] }>
  return cfg[surface === 'filter' ? 'event_filter' : 'condition']?.children ?? []
}
const save = async () => {
  await saveDraftNow()
  await sleep(150)
}
const retype = async (box: HTMLElement, text: string) => {
  await userEvent.clear(box)
  await userEvent.type(box, text)
}
const openRows = async (surface: Surface, leaves: Leaf[]) => {
  const ed = backendFor(surface === 'filter' ? def({ filter: and(...leaves) }) : def({ condition: and(...leaves) }))
  const panel = await openNode(NODE_OF[surface])
  await waitFor(() => expect(rowsIn(panel).length).toBe(leaves.length))
  await ready(() => within(rowsIn(panel)[0]).getByLabelText('欄位'), 3)
  return { ed, panel }
}
const removeRow = async (panel: HTMLElement, i: number) =>
  userEvent.click(within(rowsIn(panel)[i]).getByRole('button', { name: '移除這個條件' }))
const expectUntouched = (row: HTMLElement) => {
  expect(shown(row).op).toBe('')
  expect(shown(row).values).toEqual([])
  expect(row.textContent).not.toContain('要填數字')
  expect(within(row).queryByRole('alert')).toBeNull()
}

describe.each([
  ['條件節點', 'cond', 'total_spent'],
  ['事件篩選', 'filter', 'properties.cart_total'],
] as const)('%s', (_s, surface, ref) => {
  it('移除打錯的第一列：下一列不沾上它的比較、值與錯誤', async () => {
    const { ed, panel } = await openRows(surface, [leaf(ref, 'GT', 1), leaf(ref, '')])
    await retype(within(rowsIn(panel)[0]).getByLabelText('值'), '1,000')
    await removeRow(panel, 0)
    await waitFor(() => expect(rowsIn(panel).length).toBe(1))
    expectUntouched(rowsIn(panel)[0])
    await save()
    expect(JSON.stringify(childrenOf(ed, surface))).not.toMatch(/GT|1000|1,000/)
  })

  it('移除打錯的中間列：前後兩列各自照舊', async () => {
    const { ed, panel } = await openRows(surface, [leaf(ref, 'GT', 7), leaf(ref, 'GT', 1), leaf(ref, '')])
    await retype(within(rowsIn(panel)[1]).getByLabelText('值'), '1,000')
    await removeRow(panel, 1)
    await waitFor(() => expect(rowsIn(panel).length).toBe(2))
    expect(shown(rowsIn(panel)[0])).toMatchObject({ op: 'GT', values: ['7'] })
    expectUntouched(rowsIn(panel)[1])
    await save()
    expectSame(rowsIn(panel)[0], childrenOf(ed, surface)[0])
  })
})

describe('退出屬性', () => {
  const open = async (leaves: Leaf[]) => {
    const ed = backendFor(def({ settings: { global_exit: { on_match: 'EXITED', conditions: leaves } } }))
    await openEditor()
    await userEvent.click(await screen.findByRole('button', { name: '旅程設定' }))
    await ready(() => screen.getByRole('combobox', { name: '退出屬性 1' }), 4)
    return ed
  }
  const rowOf = (i: number) => screen.getByRole('combobox', { name: `退出屬性 ${i}` }).closest('li')!
  const view = (i: number) => {
    const row = rowOf(i)
    const op = within(row).queryByLabelText(`退出比較 ${i}`) as HTMLSelectElement | null
    const box = within(row).queryByLabelText(`退出值 ${i}`) as HTMLInputElement | null
    return { field: select(screen.getByRole('combobox', { name: `退出屬性 ${i}` })).value, op: op?.value ?? '', value: box && !box.disabled ? box.value : '' }
  }
  const remove = (i: number) => userEvent.click(within(rowOf(i)).getByRole('button', { name: '移除這個退出條件' }))
  const exits = (ed: Editor) => (ed.state.definition.settings.global_exit as { conditions: Leaf[] }).conditions
  const count = () => screen.queryAllByRole('combobox', { name: /^退出屬性/ }).length

  it('移除打錯的第一列：下一列不沾上它的比較、值與錯誤', async () => {
    const ed = await open([leaf('total_spent', 'GT', 1), leaf('total_spent', '')])
    await retype(screen.getByLabelText('退出值 1'), '1,000')
    await remove(1)
    await waitFor(() => expect(count()).toBe(1))
    expect(view(1)).toEqual({ field: 'total_spent', op: '', value: '' })
    expect(rowOf(1).textContent).not.toContain('要填數字')
    await save()
    expect(exits(ed)).toEqual([leaf('total_spent', '')])
  })

  it('移除打錯的中間列：前後兩列各自照舊', async () => {
    const ed = await open([leaf('total_spent', 'GT', 7), leaf('total_spent', 'GT', 1), leaf('total_spent', '')])
    await retype(screen.getByLabelText('退出值 2'), '1,000')
    await remove(2)
    await waitFor(() => expect(count()).toBe(2))
    expect(view(1)).toEqual({ field: 'total_spent', op: 'GT', value: '7' })
    expect(view(2)).toEqual({ field: 'total_spent', op: '', value: '' })
    expect(rowOf(2).textContent).not.toContain('要填數字')
    await save()
    expect(exits(ed)).toEqual([leaf('total_spent', 'GT', 7), leaf('total_spent', '')])
  })
})
