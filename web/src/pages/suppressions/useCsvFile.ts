// 選到的檔案：讀進瀏覽器、解碼、解析；有問題就在這裡擋下
import { useRef, useState } from 'react'
import { num } from '../entry-holds/model'
import { decode, detectEncoding, looksLikeHeader, MAX_ROWS, parseCsv, type Encoding } from './csv'

export interface CsvFile {
  name: string
  bytes: ArrayBuffer
  encoding: Encoding
  rows: string[][]
  /** 看起來第一列是欄名；沒有的話讓人自己勾 */
  detected: boolean
  hasHeader: boolean
}
export interface FileProblem {
  title: string
  detail: string
}

const readBytes = (file: File) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })

function unreadable(name: string): FileProblem {
  const excel = /\.xlsx?$/i.test(name)
  return {
    title: '讀不懂這個檔案',
    detail: excel
      ? `「${name}」是 Excel 檔。請在 Excel 選「另存新檔」，類型選 CSV，再傳一次。`
      : `「${name}」不是 CSV 檔。請另存成 CSV，再傳一次。`,
  }
}
const empty = (name: string): FileProblem => ({ title: '這個檔案沒有內容', detail: `「${name}」是空的，請確認匯出時有選到資料。` })

function parse(name: string, bytes: ArrayBuffer, encoding: Encoding): CsvFile | FileProblem {
  const text = decode(bytes, encoding)
  if (text.includes('\0')) return unreadable(name)
  const rows = parseCsv(text)
  if (rows.length === 0) return empty(name)
  const detected = looksLikeHeader(rows[0])
  const count = rows.length - (detected ? 1 : 0)
  if (count === 0) return empty(name)
  if (count > MAX_ROWS) return { title: `這個檔案有 ${num(count)} 列，一次最多 50,000 列`, detail: '請分成兩個檔案，分次上傳。' }
  return { name, bytes, encoding, rows, detected, hasHeader: detected }
}

export function useCsvFile() {
  const [file, setFile] = useState<CsvFile | null>(null)
  const [problem, setProblem] = useState<FileProblem | null>(null)
  const latest = useRef(0)

  function show(result: CsvFile | FileProblem) {
    if ('rows' in result) {
      setFile(result)
      setProblem(null)
    } else {
      setFile(null)
      setProblem(result)
    }
  }

  async function choose(chosen: File) {
    const mine = ++latest.current
    if (!/\.(csv|txt)$/i.test(chosen.name)) return show(unreadable(chosen.name))
    let bytes: ArrayBuffer
    try {
      bytes = await readBytes(chosen)
    } catch {
      return show(unreadable(chosen.name))
    }
    if (mine !== latest.current) return
    show(bytes.byteLength === 0 ? empty(chosen.name) : parse(chosen.name, bytes, detectEncoding(bytes)))
  }

  return {
    file,
    problem,
    choose,
    reread: (encoding: Encoding) => file && show(parse(file.name, file.bytes, encoding)),
    setHasHeader: (hasHeader: boolean) => setFile((f) => f && { ...f, hasHeader }),
  }
}
