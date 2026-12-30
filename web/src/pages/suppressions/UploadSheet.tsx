import { useCallback, useMemo, useState } from 'react'
import { previewSuppressionImport } from '../../api/client'
import type { IdentifierType } from '../../api/types'
import { useFetch } from '../../useFetch'
import { BadRows } from './BadRows'
import { ColumnChooser, columnCount } from './ColumnChooser'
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
  // 使用者選的欄與種類，記著是對哪一次讀出來的內容選的（rows）：換了檔案或編碼就不算數
  const [picked, setPicked] = useState<{ rows: string[][]; column: number } | null>(null)
  const [chosen, setChosen] = useState<{ rows: string[][]; type: IdentifierType | '' } | null>(null)
  const [note, setNote] = useState('')
  const single = !!file && columnCount(file) === 1
  const column = !file ? null : picked?.rows === file.rows ? picked.column : single ? 0 : null
  // 只有一欄時欄名猜得出種類就先選好；勾掉「第一列是欄名」仍照原本認出的欄名猜
  const guessed = single && (file.detected || file.hasHeader) ? guessType(file.rows[0][0] ?? '') : ''
  // 沿用上一個檔的種類會把手機號碼記成別種識別碼，那些人仍收得到行銷訊息
  const type: IdentifierType | '' = file && chosen?.rows === file.rows ? chosen.type : guessed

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
      setPicked({ rows: file.rows, column: index })
      setChosen({ rows: file.rows, type: file.hasHeader ? guessType(file.rows[0][index] ?? '') : '' })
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
          <FilePicker
            // 換檔、換編碼：上一次被拒絕的訊息不留在新內容下面
            csv={{
              ...csv,
              choose: (picking) => {
                reset()
                return csv.choose(picking)
              },
              reread: (encoding) => {
                reset()
                csv.reread(encoding)
              },
            }}
            disabled={locked}
          >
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
                  setChosen({ rows: file.rows, type: t })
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
