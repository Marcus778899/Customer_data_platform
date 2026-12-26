// 條件編輯器共用的狀態（避免一路往下傳 props）
import { createContext, useContext } from 'react'
import type { patchNode, Problem } from './draft'
import type { Names } from './say'
import type { Dictionary } from './useDictionary'

export interface Editor {
  dict: Dictionary
  names: Names
  isAdmin: boolean
  /** 編輯中的受眾（不能引用自己） */
  selfId: string | undefined
  patch: (key: string, patch: Parameters<typeof patchNode>[2]) => void
  remove: (key: string, label: string) => void
  /** 沒填完或填錯 */
  problems: Map<string, Problem>
  /** 後端回報的錯誤 */
  errors: Map<string, string>
  numbers: Map<string, string>
  /** 按過儲存：空白的格子也要講 */
  asked: boolean
  /** 條件已滿 50 個 */
  full: boolean
}

export const EditorContext = createContext<Editor | null>(null)
export function useEditor(): Editor {
  const value = useContext(EditorContext)
  if (!value) throw new Error('EditorContext missing')
  return value
}
