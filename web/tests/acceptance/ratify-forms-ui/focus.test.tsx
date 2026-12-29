// @vitest-environment jsdom
/**
 * 受眾編輯頁移除／復原後的焦點（A15-3）。
 *
 * 期望：移除後到同一層的下一個，沒有就上一個，停在它的第一格；同一層都沒有了：組內停在這一組的第一顆
 * 「加入」鈕、條件全部移除停在「你想找哪一群人？」第一個選項、排除全部移除停在「排除一個受眾」；
 * 沒有欄位就第一顆「加入」鈕，選單載入失敗、沒有「加入」鈕時停在「復原」。復原：停在復原那一個的第一格。
 *
 * 列舉：位置（最外層、組內、篩選項、排除）× 移除第幾個（第一、中間、最後、唯一）×
 * 旁邊是什麼（條件、空的一組、有條件的一組）× 欄位選單讀到／讀不到。
 */
import { cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  S, addKind, attr, audiences, chosen, ex, mockApi, openEdit, openView, problem, reset, user, link,
  type Definition, type Stored, type Tree, type User,
} from '../audience-builder-ui/fixtures'

beforeEach(reset)
afterEach(() => { cleanup(); reset() })

// ---------- 資料：每個條件帶一個認得出來的值 ----------
type Item = { c: string } | { s: string } | { g: Item[] }
const C = (c: string): Item => ({ c })
const G = (...g: Item[]): Item => ({ g })
const toTree = (i: Item): Tree =>
  'c' in i ? attr('city', 'EQ', i.c)
    : 's' in i ? { type: 'segment', segment_id: i.s, is_member: true }
      : { op: 'OR', children: i.g.map(toTree) }

const NAME = '焦點測試'
function withDefinition(definition: Definition) {
  const me: Stored = {
    segment_id: '01JF0SEGMENT00000000000F1', name: NAME, description: null, version: 1,
    updated_at: '2026-12-20T02:00:00Z', definition, journeys: [],
  }
  return mockApi({ audiences: [me, ...audiences()] })
}

const WARN = /載入失敗，暫時不能新增條件/
async function open(definition: Definition, menu: 'loaded' | 'failed' = 'loaded'): Promise<User> {
  const api = withDefinition(definition)
  const u = user()
  if (menu === 'loaded') {
    await openEdit(u, NAME)
    await waitFor(() => expect(screen.queryByText('載入中…')).toBeNull())
  } else {
    await openView(u, NAME)
    api.override = (c) => (c.path === '/api/v1/fields' ? problem(500, 'INTERNAL_ERROR') : null)
    await u.click(link(/編輯受眾/))
    await screen.findByLabelText('受眾名稱')
    await screen.findByText(WARN)
  }
  return u
}
const tree = (items: Item[]): Definition => ({ tree: { op: 'AND', children: items.map(toTree) }, exclusions: [] })

// ---------- 期望值 ----------
/** 同一層：下一個，沒有就上一個；都沒有 = null */
const neighbor = <T,>(list: T[], at: number): T | null => list[at + 1] ?? list[at - 1] ?? null
const firstLeaf = (i: Item): Item => ('g' in i ? firstLeaf(i.g[0]) : i)

// ---------- 看焦點 ----------
const active = () => document.activeElement as HTMLElement
const describeActive = () =>
  active() === document.body ? '（焦點不見了）' : `${active().tagName} ${active().getAttribute('aria-label') ?? active().textContent}`
/** 焦點所在那一列填的值 */
function ownMark(): string | null {
  for (let e: HTMLElement | null = active(); e && e !== document.body; e = e.parentElement) {
    const filled = [...e.querySelectorAll('input')].filter((i) => i.value !== '')
    if (filled.length) return filled[0].value
  }
  return null
}
async function onField(want: Item, label = '欄位') {
  await waitFor(() => {
    const leaf = firstLeaf(want)
    if ('s' in leaf) {
      expect(active().getAttribute('aria-label'), describeActive()).toBe('是否在裡面')
      return
    }
    expect(active().getAttribute('aria-label'), describeActive()).toBe(label)
    expect(ownMark()).toBe((leaf as { c: string }).c)
  })
}
const addButtons = () => screen.queryAllByRole('button', { name: /^客戶做過的事/ })
const groups = () => screen.queryAllByRole('heading', { name: '這一組裡' }).map((h) => h.closest('li')!)
async function onGroupAdd(groupIndex = 0) {
  await waitFor(() => {
    expect(active().textContent, describeActive()).toContain('客戶做過的事')
    expect(groups()[groupIndex].contains(active())).toBe(true)
  })
}
async function onEmptyStart() {
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: '你想找哪一群人？' })).toBeTruthy()
    expect(active(), describeActive()).toBe(addButtons()[0])
  })
}
async function onUndo() {
  await waitFor(() => expect(active(), describeActive()).toBe(screen.getByRole('button', { name: '復原' })))
}
/** 用鍵盤按 */
async function press(u: User, el: HTMLElement) {
  el.focus()
  await u.keyboard('{Enter}')
}
const removeCard = (u: User, no: string) => press(u, screen.getByRole('button', { name: `移除條件 ${no}` }))
const removeGroup = (u: User, index = 0) => press(u, screen.getAllByRole('button', { name: '移除這組' })[index])
const undo = (u: User) => press(u, screen.getByRole('button', { name: '復原' }))

// ---------- 最外層 ----------
const TOP: [string, Item[], number][] = []
const kinds: [string, (mark: string) => Item][] = [
  ['條件', (m) => C(m)],
  ['有條件的一組', (m) => G(C(`${m}-1`), C(`${m}-2`))],
]
for (const [nk, make] of kinds) {
  for (const [rk, removed] of kinds) {
    TOP.push([`移除第一個（${rk}），下一個是${nk}`, [removed('r'), make('next'), C('z')], 0])
    TOP.push([`移除中間（${rk}），下一個是${nk}、上一個是條件`, [C('a'), removed('r'), make('next')], 1])
    TOP.push([`移除最後（${rk}），上一個是${nk}`, [C('a'), make('prev'), removed('r')], 2])
  }
}

async function removeTop(u: User, items: Item[], at: number) {
  if ('g' in items[at]) await removeGroup(u, items.slice(0, at).filter((i) => 'g' in i).length)
  else await removeCard(u, String(at + 1))
}

describe('最外層', () => {
  it.each(TOP)('%s', async (_n, items, at) => {
    const u = await open(tree(items))
    await removeTop(u, items, at)
    await onField(neighbor(items, at)!)
    await undo(u)
    await onField(items[at])
  })

  it.each([
    ['條件', C('only')],
    ['有條件的一組', G(C('g1'), C('g2'))],
  ] as const)('移除唯一的（%s）：停在第一個選項；復原回到它的第一格', async (_n, only) => {
    const u = await open(tree([only]))
    await removeTop(u, [only], 0)
    await onEmptyStart()
    await undo(u)
    await onField(only)
  })

  it.each(['移除前一張', '移除後一張'] as const)('旁邊是空的一組（%s）：停在它的第一顆「加入」鈕', async (which) => {
    const u = await open(tree([C('a')]))
    await press(u, screen.getByRole('button', { name: '一組條件' }))
    if (which === '移除前一張') {
      await removeCard(u, '1')
    } else {
      await addKind(u, '客戶資料')
      await removeCard(u, '3')
    }
    await onGroupAdd()
  })

  it.each(['唯一', '最後'] as const)('移除空的一組（%s）', async (where) => {
    const u = await open(tree([C('a')]))
    await press(u, screen.getByRole('button', { name: '一組條件' }))
    if (where === '唯一') await removeCard(u, '1')
    await removeGroup(u)
    if (where === '唯一') await onEmptyStart()
    else await onField(C('a'))
    await undo(u)
    await onGroupAdd()
  })
})

// ---------- 組內（外層前後各放一個，確認沒跑出去） ----------
const inGroup = (inner: Item[]) => [C('before'), G(...inner), C('after')]
const letter = (i: number) => 'abc'[i]

describe('組內', () => {
  it.each([
    ['第一個', [C('p'), C('q'), C('r')], 0],
    ['中間', [C('p'), C('q'), C('r')], 1],
    ['最後', [C('p'), C('q'), C('r')], 2],
    ['第一個、下一個是組中組', [C('p'), G(C('q1'), C('q2'))], 0],
  ] as const)('移除%s：停在同一組的旁邊那一個；復原回到它', async (_n, inner, at) => {
    const u = await open(tree(inGroup([...inner])))
    await removeCard(u, `2${letter(at)}`)
    await onField(neighbor<Item>([...inner], at)!)
    await undo(u)
    await onField(inner[at]!)
  })

  it('移除組內唯一的：停在這一組的第一顆「加入」鈕；復原回到它', async () => {
    const u = await open(tree(inGroup([C('p')])))
    await removeCard(u, '2a')
    await onGroupAdd()
    await undo(u)
    await onField(C('p'))
  })
})

// ---------- 「只算某些事件」的篩選 ----------
type Filter = string | string[]
const filterNode = (f: Filter): Tree =>
  typeof f === 'string' ? attr('properties.amount', 'GT', Number(f)) : { op: 'OR', children: f.map(filterNode) }
const withFilter = (items: Filter[]): Definition => ({
  tree: {
    op: 'AND',
    children: [
      { type: 'behavior', event: 'order_completed', occurrence: 'ANY', event_filter: { op: 'AND', children: items.map(filterNode) } },
      attr('city', 'EQ', 'after'),
    ],
  },
  exclusions: [],
})
const removeItem = (u: User, at: number) => press(u, screen.getAllByRole('button', { name: '移除這一項' })[at])
const onFilter = (f: Filter) => onField(C(typeof f === 'string' ? f : f[0]), '事件屬性')

describe('篩選項', () => {
  it.each([
    ['第一個', ['11', '22', '33'], 0],
    ['中間', ['11', '22', '33'], 1],
    ['最後', ['11', '22', '33'], 2],
    ['兩個裡的後一個', ['11', '22'], 1],
    ['第一個、下一個是一組', ['11', ['22', '33']], 0],
  ] as [string, Filter[], number][])('移除%s：停在旁邊那一項的第一格；復原回到它', async (_n, items, at) => {
    const u = await open(withFilter(items))
    await removeItem(u, at)
    await onFilter(neighbor(items, at)!)
    await undo(u)
    await onFilter(items[at])
  })
})

// ---------- 要排除的人 ----------
const IDS = [S.complaint, S.vip, S.active]
const NAMES = ['客訴處理中', 'VIP 名單', '近期活躍客戶'].map((n) => n.replace(/\s+/g, ''))

describe('要排除的受眾', () => {
  it.each([
    ['第一個', 3, 0],
    ['中間', 3, 1],
    ['最後', 3, 2],
    ['兩個裡的第一個', 2, 0],
    ['唯一', 1, 0],
  ] as const)('移除%s', async (_n, count, at) => {
    const u = await open({ tree: attr('city', 'EQ', 'x'), exclusions: ex(...IDS.slice(0, count)) })
    await screen.findAllByRole('button', { name: /^不排除/ })
    await press(u, screen.getAllByRole('button', { name: /^不排除/ })[at])
    const next = neighbor(NAMES.slice(0, count), at)
    await waitFor(() => {
      if (next === null) {
        expect(active(), describeActive()).toBe(screen.getByRole('button', { name: /排除一個受眾/ }))
      } else {
        expect(active().getAttribute('aria-label'), describeActive()).toBe('要排除的受眾')
        expect(chosen(active() as HTMLSelectElement)).toBe(next)
      }
    })
    expect(screen.queryByRole('button', { name: '復原' })).toBeNull()
  })

  it('改選不是移除：焦點留在原地', async () => {
    const u = await open({ tree: attr('city', 'EQ', 'x'), exclusions: ex(S.complaint, S.vip) })
    const second = screen.getAllByLabelText('要排除的受眾')[1] as HTMLSelectElement
    await waitFor(() => expect(second.options.length).toBeGreaterThan(3))
    await u.selectOptions(second, S.active)
    expect(active()).toBe(second)
  })
})

// ---------- 欄位選單讀不到 ----------
const SEG: Item = { s: S.complaint }

describe('欄位選單載入失敗', () => {
  it('移除唯一的條件：沒有「加入」鈕，停在「復原」', async () => {
    const u = await open(tree([C('only')]), 'failed')
    await removeCard(u, '1')
    await onUndo()
    expect(addButtons()).toHaveLength(0)
  })

  it('移除唯一的一組：停在「復原」', async () => {
    const u = await open(tree([G(C('g1'), C('g2'))]), 'failed')
    await removeGroup(u)
    await onUndo()
  })

  it.each([
    ['第一個', [C('r'), SEG, C('z')], 0],
    ['中間', [C('a'), C('r'), SEG], 1],
    ['最後', [C('a'), SEG, C('r')], 2],
  ] as const)('移除%s、旁邊的條件有能用的欄位：停在它的第一格', async (_n, items, at) => {
    const u = await open(tree([...items]), 'failed')
    await removeCard(u, String(at + 1))
    await onField(SEG)
  })

  it.each([
    ['第一個', 0],
    ['中間', 1],
    ['最後', 2],
  ] as const)('移除%s、旁邊沒有能用的欄位也沒有自己的「加入」鈕：停在「復原」', async (_n, at) => {
    const u = await open(tree([C('p'), C('q'), C('s')]), 'failed')
    await removeCard(u, String(at + 1))
    await onUndo()
  })

  it('組內唯一的：停在這一組的第一顆「加入」鈕', async () => {
    const u = await open(tree([C('before'), G(C('p')), C('after')]), 'failed')
    await removeCard(u, '2a')
    await onGroupAdd()
  })

  it('組內還有別的條件（有能用的欄位）：停在它', async () => {
    const u = await open(tree([C('before'), G(C('p'), SEG)]), 'failed')
    await removeCard(u, '2a')
    await onField(SEG)
  })

  it('復原一個有能用欄位的條件：停在它的第一格', async () => {
    const u = await open(tree([SEG]), 'failed')
    await removeCard(u, '1')
    await onUndo()
    await undo(u)
    await onField(SEG)
  })

  it('排除全部移除：停在「排除一個受眾」', async () => {
    const u = await open({ tree: attr('city', 'EQ', 'x'), exclusions: ex(S.complaint) }, 'failed')
    await press(u, (await screen.findAllByRole('button', { name: /^不排除/ }))[0])
    await waitFor(() => expect(active(), describeActive()).toBe(screen.getByRole('button', { name: /排除一個受眾/ })))
  })
})
