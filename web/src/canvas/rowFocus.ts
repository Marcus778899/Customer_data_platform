// 移除條件列、群組、退出條件後的焦點（條件節點、事件篩選、退出屬性共用）：
// 遞補上來的那一列，沒有就上一列；清單空了給加入鈕。只在使用者按移除時呼叫。
import { flushSync } from 'react-dom'

const CONTROL = 'select:not(:disabled), input:not(:disabled), button:not(:disabled)'

/** 清單結構：容器 > ul > li（一列），容器 > .cond-add（加入鈕） */
export function removeAndFocus(button: HTMLElement, remove: () => void) {
  const row = button.closest('li')
  const list = row?.parentElement
  const box = list?.parentElement
  const outer = button.closest('fieldset, aside')
  if (!row || !list || !box) return remove()
  const index = Array.from(list.children).indexOf(row)
  flushSync(remove)
  const next = list.isConnected ? list.children[Math.min(index, list.children.length - 1)] : undefined
  const target = next
    ? next.querySelector<HTMLElement>(CONTROL)
    : // 事件篩選整個清空時群組本身也不在了，改到空狀態的按鈕
      box.isConnected
      ? box.querySelector<HTMLElement>(':scope > .cond-add button')
      : outer?.querySelector<HTMLElement>('.efempty button')
  target?.focus()
}

/** A/B 分組：fieldset > .row2（一組，可移除時帶一顆鈕）、fieldset > button（新增分組） */
export function removeSplitAndFocus(button: HTMLElement, remove: () => void) {
  const row = button.closest('.row2')
  const box = row?.parentElement
  if (!row || !box) return remove()
  const index = Array.from(box.querySelectorAll(':scope > .row2')).indexOf(row)
  flushSync(remove)
  const buttons = box.querySelectorAll<HTMLElement>(':scope > .row2 > button')
  // 剩 2 組時移除鈕都不見，改到「新增分組」
  const target = buttons[Math.min(index, buttons.length - 1)] ?? box.querySelector<HTMLElement>(':scope > button')
  target?.focus()
}
