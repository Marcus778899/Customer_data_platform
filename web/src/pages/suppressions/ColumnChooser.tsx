// 哪一欄、是什麼、說明
import { useId } from 'react'
import type { IdentifierType } from '../../api/types'
import { CodeText } from '../../components/KeyValues'
import { identifierLabel } from '../../format'
import type { CsvFile } from './useCsvFile'

export const columnCount = (file: CsvFile) => file.rows.reduce((n, r) => Math.max(n, r.length), 0)

const TYPES: IdentifierType[] = ['EMAIL', 'PHONE', 'MEMBER_ID', 'LINE_USER_ID', 'DEVICE_ID']

export function ColumnChooser({
  file,
  column,
  type,
  note,
  disabled,
  onColumn,
  onHasHeader,
  onType,
  onNote,
}: {
  file: CsvFile
  column: number | null
  type: IdentifierType | ''
  note: string
  disabled: boolean
  onColumn: (index: number) => void
  onHasHeader: (value: boolean) => void
  onType: (type: IdentifierType | '') => void
  onNote: (note: string) => void
}) {
  const id = useId()
  const body = file.rows.slice(file.hasHeader ? 1 : 0)
  const width = columnCount(file)
  return (
    <>
      <fieldset className="sup-cols" disabled={disabled}>
        <legend className="sup-q">哪一欄是要封鎖的人？</legend>
        <div>
          {Array.from({ length: width }, (_, i) => {
            const sample = body
              .slice(0, 3)
              .map((r) => r[i] || '（空白）')
              .join('、')
            return (
              <label key={i}>
                <input type="radio" name={id} checked={column === i} onChange={() => onColumn(i)} />
                <b>
                  <CodeText code={(file.hasHeader && file.rows[0][i]) || `第 ${i + 1} 欄`} />
                </b>
                <span title={sample}>{sample}</span>
              </label>
            )
          })}
        </div>
      </fieldset>
      {/* 欄名是猜的，一定要能改：猜錯的話第一個人不會被封鎖 */}
      <label className="check">
        <input type="checkbox" checked={file.hasHeader} disabled={disabled} onChange={(e) => onHasHeader(e.target.checked)} />
        第一列是欄名，不要算進去
      </label>
      <div className="sup-two">
        <div className="field">
          <label htmlFor={`${id}-type`}>這一欄是什麼</label>
          <select id={`${id}-type`} value={type} disabled={disabled} onChange={(e) => onType(e.target.value as IdentifierType | '')}>
            <option value="">請選擇</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {identifierLabel(t)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-note`}>說明（選填，會留在紀錄裡）</label>
          <input id={`${id}-note`} type="text" maxLength={200} value={note} disabled={disabled} onChange={(e) => onNote(e.target.value)} />
          <span className="hint">{note.length} / 200</span>
        </div>
      </div>
    </>
  )
}
