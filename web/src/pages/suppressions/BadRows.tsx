// 格式不對的列：原值用瀏覽器裡的檔案顯示，列號是檔案的第幾列
import { useState } from 'react'
import type { ImportResult } from '../../api/types'
import { num } from '../entry-holds/model'
import { fileRow } from './csv'

const FIRST = 4

export function BadRows({ result, values, hasHeader }: { result: ImportResult; values: string[]; hasHeader: boolean }) {
  const [all, setAll] = useState(false)
  const listed = result.invalid_rows
  const shown = all ? listed : listed.slice(0, FIRST)
  return (
    <div className="sup-badbox">
      <section className="card">
        <h2 className="sup-q">格式不對的 {num(result.invalid)} 列</h2>
        {result.invalid > listed.length && <p className="muted">只列出前 {num(listed.length)} 列。</p>}
        <ul className="sup-bad">
          {shown.map((r) => {
            const raw = values[r.row - 1] ?? ''
            const blank = raw.trim() === ''
            return (
              <li key={r.row}>
                <span>第 {num(fileRow(r.row, hasHeader))} 列</span>
                <code>{blank ? '（空白）' : raw}</code>
                <span>{blank ? '沒有內容' : r.message}</span>
              </li>
            )
          })}
        </ul>
        {!all && listed.length > FIRST && (
          <p>
            <button type="button" className="btn ghost-dark sm" onClick={() => setAll(true)}>
              看其他 {num(listed.length - FIRST)} 列
            </button>
          </p>
        )}
      </section>
    </div>
  )
}
