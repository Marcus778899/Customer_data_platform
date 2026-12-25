import { Fragment } from 'react'
import { childPath, indexPath, isPlainObject } from '../format'
import { Badge } from './ui'

/** 是否「已遮罩」只看契約的 masked_paths（§4.4），不比對 *** 字樣（D-014／D-021） */
function Value({ value, path, masked }: { value: unknown; path: string; masked: ReadonlySet<string> }) {
  const badge = masked.has(path) ? <Badge tone="neutral">已遮罩</Badge> : null
  if (Array.isArray(value)) {
    return (
      <>
        <dl className="kv">
          {value.map((v, i) => (
            <Fragment key={i}>
              <dt>[{i}]</dt>
              <dd>
                <Value value={v} path={indexPath(path, i)} masked={masked} />
              </dd>
            </Fragment>
          ))}
        </dl>
        {badge}
      </>
    )
  }
  if (isPlainObject(value)) {
    return (
      <>
        <KeyValues data={value} basePath={path} masked={masked} />
        {badge}
      </>
    )
  }
  return (
    <>
      <span className="mono">{value === null ? 'null' : String(value)}</span> {badge}
    </>
  )
}

/** 欄位代碼：只在「.」「_」後可斷行（#356），文字內容不變 */
export function CodeText({ code }: { code: string }) {
  return code.split(/(?<=[._])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}

export function KeyValues({
  data,
  basePath,
  masked,
}: {
  data: Record<string, unknown>
  basePath: string
  masked: ReadonlySet<string>
}) {
  return (
    <dl className="kv paths">
      {Object.entries(data).map(([k, v]) => (
        <Fragment key={k}>
          <dt className="path">
            <CodeText code={k} />
          </dt>
          <dd>
            <Value value={v} path={childPath(basePath, k)} masked={masked} />
          </dd>
        </Fragment>
      ))}
    </dl>
  )
}
