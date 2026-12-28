// 選檔：真的 input type=file，拖放只是捷徑
import { useRef, useState, type ReactNode } from 'react'
import { LucideIcon } from '../../components/LucideIcon'
import { num } from '../entry-holds/model'
import { detectEncoding, ENCODING_LABEL, type Encoding } from './csv'
import type { useCsvFile } from './useCsvFile'

export function FilePicker({
  csv,
  disabled,
  children,
}: {
  csv: ReturnType<typeof useCsvFile>
  disabled: boolean
  /** 選好檔案之後的選項 */
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const { file, problem, choose, reread } = csv
  const pick = () => !disabled && input.current?.click()
  const other: Encoding = file?.encoding === 'big5' ? 'utf-8' : 'big5'
  /** 合法 UTF-8 的檔不用問 */
  const offerReread = file && (file.encoding === 'big5' || detectEncoding(file.bytes) === 'big5')
  const rows = file ? file.rows.length - (file.hasHeader ? 1 : 0) : 0

  return (
    <div className="sup-up">
      <input
        ref={input}
        className="sr"
        type="file"
        tabIndex={-1}
        aria-label="選擇 CSV 檔"
        accept=".csv,text/csv"
        disabled={disabled}
        onChange={(e) => {
          const chosen = e.target.files?.[0]
          e.target.value = ''
          if (chosen) void choose(chosen)
        }}
      />
      {problem && (
        <div className="msg error" role="alert">
          <p>
            <strong>{problem.title}</strong>
          </p>
          <p>{problem.detail}</p>
        </div>
      )}
      {file ? (
        <>
          <div className="card sup-file">
            <LucideIcon name="file-text" />
            <p>
              <b>{file.name}</b>
              <small>
                {num(rows)} 列{file.hasHeader && '・第一列是欄名'}・中文編碼 {ENCODING_LABEL[file.encoding]}
              </small>
            </p>
            <button type="button" className="btn ghost-dark" aria-disabled={disabled || undefined} onClick={pick}>
              換一個檔案
            </button>
          </div>
          {offerReread && (
            <p className="muted">
              下面的欄名看起來是亂碼嗎？{' '}
              <button type="button" className="btn secondary sm" onClick={() => !disabled && reread(other)}>
                改用 {ENCODING_LABEL[other]} 讀
              </button>
            </p>
          )}
          {children}
        </>
      ) : (
        <div
          className={`sup-drop${over ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            const chosen = e.dataTransfer.files[0]
            if (chosen) void choose(chosen)
          }}
        >
          <LucideIcon name="file-up" />
          <p>
            <b>把 CSV 檔拖到這裡</b>
          </p>
          <p>
            <button type="button" className="btn" onClick={pick}>
              選擇檔案
            </button>
          </p>
          <p className="muted">Excel 請先另存成 CSV。第一列可以是欄名，也可以沒有。</p>
        </div>
      )}
    </div>
  )
}
