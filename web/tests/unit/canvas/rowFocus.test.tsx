// @vitest-environment jsdom
/** 移除列後的焦點：停用順延、遞補群組／只有移除鈕的列；打開與改值不搶焦點。 */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { removeAndFocus } from '../../../src/canvas/rowFocus'

afterEach(cleanup)

type Kind = 'field' | 'disabled' | 'group' | 'unsupported'

function List({ initial }: { initial: [string, Kind][] }) {
  const [rows, setRows] = useState(initial)
  return (
    <fieldset>
      <ul>
        {rows.map(([id, kind]) => (
          <li key={id}>
            {kind === 'group' && <button type="button">全部符合{id}</button>}
            {(kind === 'field' || kind === 'disabled') && <input aria-label={`欄位${id}`} disabled={kind === 'disabled'} />}
            <button type="button" onClick={(e) => removeAndFocus(e.currentTarget, () => setRows(rows.filter((r) => r[0] !== id)))}>
              移除{id}
            </button>
          </li>
        ))}
      </ul>
      <div className="cond-add">
        <button type="button">加入</button>
      </div>
    </fieldset>
  )
}
const remove = (id: string) => userEvent.click(screen.getByRole('button', { name: `移除${id}` }))

describe('removeAndFocus', () => {
  it.each([
    ['disabled', '移除b'],
    ['group', '全部符合b'],
    ['unsupported', '移除b'],
  ] as const)('遞補列是 %s → %s', async (kind, name) => {
    render(<List initial={[['a', 'field'], ['b', kind]]} />)
    await remove('a')
    expect(document.activeElement).toBe(screen.getByRole('button', { name }))
  })
  it('打開與改值不搶焦點；清空後到加入鈕', async () => {
    render(<List initial={[['a', 'field']]} />)
    expect(document.activeElement).toBe(document.body)
    await userEvent.type(screen.getByLabelText('欄位a'), 'x')
    expect(document.activeElement).toBe(screen.getByLabelText('欄位a'))
    await remove('a')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '加入' }))
  })
})
