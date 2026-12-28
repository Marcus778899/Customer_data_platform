import { useCallback, useMemo, useState } from 'react'
import { previewSuppressionImport } from '../../api/client'
import type { IdentifierType } from '../../api/types'
import { useFetch } from '../../useFetch'
import { BadRows } from './BadRows'
import { ColumnChooser } from './ColumnChooser'
import { guessType } from './csv'
import { FilePicker } from './FilePicker'
import { nounOf } from './nouns'
import { PreviewPanel } from './PreviewPanel'
import { UploadDone } from './UploadDone'
import { useCsvFile } from './useCsvFile'
import { useUpload } from './useUpload'

export function UploadSheet({ onAgain }: { onAgain: () => void }) {
  const csv = useCsvFile()
  const { file } = csv
  const [picked, setPicked] = useState<{ file: ArrayBuffer; encoding: string; column: number } | null>(null)
  const [type, setType] = useState<IdentifierType | ''>('')
  const [note, setNote] = useState('')
  // 換了檔案或編碼，原本選的欄不算數
  const column = file && picked?.file === file.bytes && picked.encoding === file.encoding ? picked.column : null

  const values = useMemo(
    () => (file && column !== null ? file.rows.slice(file.hasHeader ? 1 : 0).map((r) => r[column] ?? '') : null),
    [file, column],
  )
  const load = useMemo(() => (values?.length && type ? () => previewSuppressionImport(type, values) : null), [values, type])
  const preview = useFetch(load)
  const upload = useUpload()
  const reset = upload.reset
  // 結果不明時不能改任何選項：要先查清楚剛才送的那一份
  const locked = upload.busy || upload.state.kind === 'unknown'

  const choose = useCallback(
    (index: number) => {
      if (!file) return
      setPicked({ file: file.bytes, encoding: file.encoding, column: index })
      setType(file.hasHeader ? guessType(file.rows[0][index] ?? '') : '')
      reset()
    },
    [file, reset],
  )

  const done = upload.state.kind === 'done' ? upload.state : null
  const ready = values && type ? preview.data : undefined
  const result = done ? done.result : ready
  const noun = type ? nounOf(type) : ''
  /** 送出與查結果用同一份 */
  const current =
    file && values && type && ready
      ? { body: { type, values, file_name: file.name.slice(0, 200), note: note.trim() || undefined }, preview: ready }
      : null

  return (
    <>
      {/* 沒有右側卡片時收成一欄 */}
      <div className={`au-ed sup-ed${done?.found?.verdict === 'unclear' ? ' solo' : ''}`}>
        {done ? (
          <UploadDone done={done} onAgain={onAgain} />
        ) : (
          <FilePicker csv={csv} disabled={locked}>
            {file && (
              <ColumnChooser
                file={file}
                column={column}
                type={type}
                note={note}
                disabled={locked}
                onColumn={choose}
                onHasHeader={(v) => {
                  csv.setHasHeader(v)
                  reset()
                }}
                onType={(t) => {
                  setType(t)
                  reset()
                }}
                onNote={setNote}
              />
            )}
          </FilePicker>
        )}
        <PreviewPanel
          done={done}
          result={ready}
          error={values && type ? preview.error : undefined}
          busyRows={load && preview.loading ? values!.length : null}
          onRetry={preview.reload}
          noun={noun}
          columnName={file && column !== null ? (file.hasHeader ? file.rows[0][column] : `第 ${column + 1} 欄`) : ''}
          upload={upload}
          onSubmit={() => current && upload.submit(current)}
          onCheck={() => current && upload.check(current.body)}
        />
        {file && result && result.invalid > 0 && values && <BadRows result={result} values={values} hasHeader={file.hasHeader} />}
      </div>
      {!done && ready && (
        <div className="au-dock">
          <p>
            會加入
            <br />
            <strong>{ready.added.toLocaleString('en-US')}</strong> {noun}
          </p>
          <a className="btn secondary" href="#sup-result">
            看明細
          </a>
        </div>
      )}
    </>
  )
}
