// @vitest-environment jsdom
// 共用的待處理數跟清單的 open_count 對不上就重讀清單；第一次讀到（沒有值變成 N）也算變了
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthContext } from '../../../src/auth'
import { HoldsContext, type Holds } from '../../../src/components/holds'
import { EntryHoldsPage } from '../../../src/pages/entry-holds/EntryHoldsPage'

const list = vi.hoisted(() => vi.fn())
vi.mock('../../../src/api/client', async (load) => ({ ...(await load<object>()), listEntryHolds: list }))

afterEach(() => {
  cleanup()
  list.mockReset()
})

const holds = (openCount: number | null): Holds => ({ openCount, items: [], complete: true, refresh: () => undefined, unsureSends: new Set() })
const auth = { user: { user_id: 'u', email: 'a@b.c', display_name: '王', role: 'ADMIN' as const } }

function page(openCount: number | null) {
  return (
    <AuthContext.Provider value={auth as never}>
      <HoldsContext.Provider value={holds(openCount)}>
        <EntryHoldsPage loc={{ pathname: '/entry-holds', search: '' } as never} />
      </HoldsContext.Provider>
    </AuthContext.Provider>
  )
}
const answer = (openCount: number) => ({ items: [], next_cursor: null, open_count: openCount })
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))

it.each([
  ['第一次讀到、跟清單一樣：不重讀', 1, 1],
  ['第一次讀到、跟清單不一樣：重讀一次', 2, 2],
])('%s', async (_n, shared, reads) => {
  list.mockResolvedValue(answer(1))
  const view = render(page(null))
  await settle()
  view.rerender(page(shared))
  await settle()
  await settle()
  expect(list).toHaveBeenCalledTimes(reads)
})

it('清單還沒讀到時數字先到：讀到後才比，只重讀一次', async () => {
  list.mockResolvedValue(answer(1))
  render(page(3))
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  await settle()
  await settle()
  expect(list).toHaveBeenCalledTimes(2)
})

it('之後數字變了又對不上才再重讀；讀不到（null）不動', async () => {
  list.mockResolvedValue(answer(1))
  const view = render(page(1))
  await settle()
  view.rerender(page(null))
  await settle()
  expect(list).toHaveBeenCalledTimes(1)
  view.rerender(page(4))
  await settle()
  expect(list).toHaveBeenCalledTimes(2)
})
