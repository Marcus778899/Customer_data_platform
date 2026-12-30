// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { Dialog, TextField } from '../../../src/pages/review/Dialog'

afterEach(cleanup)

function Demo({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="測試" onClose={onClose}>
      <TextField label="原因" value="" onChange={() => undefined} autoFocus />
      <button type="button">確定</button>
    </Dialog>
  )
}

it('Tab 與 Shift+Tab 在對話框內循環；Esc 呼叫 onClose；開啟時焦點在欄位', async () => {
  const close = vi.fn()
  render(<Demo onClose={close} />)
  const box = screen.getByRole('textbox', { name: '原因' })
  const ok = screen.getByRole('button', { name: '確定' })
  expect(document.activeElement).toBe(box)
  await userEvent.tab()
  expect(document.activeElement).toBe(ok)
  await userEvent.tab()
  expect(document.activeElement).toBe(box)
  await userEvent.tab({ shift: true })
  expect(document.activeElement).toBe(ok)
  await userEvent.keyboard('{Escape}')
  expect(close).toHaveBeenCalledTimes(1)
})

function Fields({ onEnter }: { onEnter?: () => unknown }) {
  return (
    <Dialog title="欄位" onClose={() => undefined} onEnter={onEnter}>
      <input type="text" aria-label="文字" />
      <input type="text" aria-label="自己處理" onKeyDown={(e) => e.preventDefault()} />
      <input type="number" aria-label="數字" />
      <input type="checkbox" aria-label="勾選" />
      <textarea aria-label="多行" />
      <button type="button">按鈕</button>
    </Dialog>
  )
}
const enter = (name: string, init: object = {}) =>
  fireEvent.keyDown(screen.getByLabelText(name), { key: 'Enter', keyCode: 13, ...init })

it('onEnter：只收單行文字格的 Enter', () => {
  const run = vi.fn()
  render(<Fields onEnter={run} />)
  for (const name of ['自己處理', '數字', '勾選', '多行']) enter(name)
  fireEvent.keyDown(screen.getByRole('button', { name: '按鈕' }), { key: 'Enter' })
  for (const init of [{ repeat: true }, { isComposing: true }, { keyCode: 229 }]) enter('文字', init)
  fireEvent.keyDown(screen.getByLabelText('文字'), { key: 'a' })
  expect(run).not.toHaveBeenCalled()
  enter('文字')
  expect(run).toHaveBeenCalledTimes(1)
})

it('onEnter 回傳的 Promise 做完之前不再呼叫；失敗做完後可以再按', async () => {
  let done: () => void = () => undefined
  const run = vi.fn(() => new Promise<void>((resolve) => (done = resolve)))
  render(<Fields onEnter={run} />)
  enter('文字')
  enter('文字')
  expect(run).toHaveBeenCalledTimes(1)
  done()
  await Promise.resolve()
  await Promise.resolve()
  enter('文字')
  expect(run).toHaveBeenCalledTimes(2)
})

it('沒有回傳 Promise（內容沒填好）：下一次照收', () => {
  const run = vi.fn()
  render(<Fields onEnter={run} />)
  enter('文字')
  enter('文字')
  expect(run).toHaveBeenCalledTimes(2)
})

it('沒給 onEnter：不攔', () => {
  render(<Fields />)
  expect(enter('文字')).toBe(true)
})
