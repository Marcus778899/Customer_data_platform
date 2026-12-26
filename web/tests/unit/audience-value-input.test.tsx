// @vitest-environment jsdom
/** 值含分隔符號時「畫面顯示 = 送出」（仲裁 audience-builder-ui 的回歸測試） */
import { cleanup, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import {
  addKind, and, attr, audiences, button, control, lastTry, leaves, mockApi, openEdit, openNew, pick, reset, type, user,
  type Api,
} from '../acceptance/audience-builder-ui/fixtures'

afterEach(() => {
  cleanup()
  reset()
})

const card = (n: number) => within(button(`移除條件 ${n}`).closest('li') as HTMLElement)
const sent = (api: Api, ...expected: unknown[]) =>
  waitFor(() => expect(leaves(lastTry(api)!.definition.tree)).toEqual(expected), { timeout: 3000 })

async function fresh(field: string) {
  const api = mockApi()
  const u = user()
  await openNew(u)
  await addKind(u, '客戶資料')
  await pick(u, '欄位', field)
  return { api, u }
}

it('重現一：單值打兩個值再改「是其中之一」，送兩個', async () => {
  const { api, u } = await fresh('居住城市')
  await type(u, '值', '台北市, 台中市')
  await pick(u, '比較', '是其中之一')
  expect(control('值').value).toBe('台北市, 台中市')
  await sent(api, attr('city', 'IN', ['台北市', '台中市']))
})

it.each([
  ['包含任一個', 'CONTAINS_ANY'],
  ['全部包含', 'CONTAINS_ALL'],
])('重現二、三：多選清單「不包含」打兩個值再改「%s」', async (label, op) => {
  const { api, u } = await fresh('過敏原')
  await pick(u, '比較', '不包含')
  await type(u, '值', '花生、蝦')
  await pick(u, '比較', label)
  expect(control('值').value).toBe('花生、蝦')
  await sent(api, attr('allergens', op, ['花生', '蝦']))
})

it('已存的 IN ["台北,市"]：點選式送一個值，換 NOT_IN 一樣；點掉後回到輸入框', async () => {
  const data = audiences()
  data[1].definition = { tree: and(attr('city', 'IN', ['台北,市'])), exclusions: [] }
  const api = mockApi({ audiences: data })
  const u = user()
  await openEdit(u, '客訴處理中')
  const chip = () => card(1).getByRole('button', { name: '台北,市' })
  await waitFor(() => expect(chip().getAttribute('aria-pressed')).toBe('true'))
  expect(card(1).queryByLabelText('值')).toBeNull()

  await pick(u, '比較', '不是其中任何一個')
  expect(chip().getAttribute('aria-pressed')).toBe('true')
  await sent(api, attr('city', 'NOT_IN', ['台北,市']))

  await u.click(chip())
  expect(control('值').value).toBe('')
})
