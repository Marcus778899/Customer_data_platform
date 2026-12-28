// 上傳名單：檔案在瀏覽器裡讀、解碼、解析，只送出選的那一欄，原值不寫 log
import type { IdentifierType } from '../../api/types'

export const MAX_ROWS = 50_000
export type Encoding = 'utf-8' | 'big5'
export const ENCODING_LABEL: Record<Encoding, string> = { 'utf-8': 'UTF-8', big5: 'Big5' }

/** 不是合法的 UTF-8 就當 Big5（中文版 Excel 的 CSV） */
export function detectEncoding(bytes: ArrayBuffer): Encoding {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return 'utf-8'
  } catch {
    return 'big5'
  }
}
export const decode = (bytes: ArrayBuffer, encoding: Encoding) => new TextDecoder(encoding).decode(bytes)

/** 一筆紀錄 = 試算表的一列（引號內的換行不另算）；檔尾的空行不算。引號沒收尾回傳 null：後面的列會併成一格 */
export function parseCsv(text: string): string[][] | null {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endRow = () => {
    row.push(cell)
    rows.push(row)
    row = []
    cell = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') cell += text[++i]
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRow()
    } else cell += c
  }
  if (quoted) return null
  if (cell !== '' || row.length) endRow()
  while (rows.length && rows[rows.length - 1].every((v) => v === '') && rows[rows.length - 1].length === 1) rows.pop()
  return rows
}

/** 第一列沒有像資料的格子（email、連續數字）才當欄名 */
export const looksLikeHeader = (first: string[]) => first.every((v) => !v.includes('@') && !/\d{3}/.test(v))

export function guessType(header: string): IdentifierType | '' {
  if (/e-?mail|信箱|電子郵件/i.test(header)) return 'EMAIL'
  if (/phone|mobile|手機|電話/i.test(header)) return 'PHONE'
  return ''
}

/** values 的位置（API 的 row，從 1 起）換成檔案的第幾列 */
export const fileRow = (position: number, hasHeader: boolean) => position + (hasHeader ? 1 : 0)
