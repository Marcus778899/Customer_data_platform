// 名單裡有哪些欄位；進階資訊是畫面上唯一放 ID 的地方（D-080）
import type { ExportList } from '../../api/types'
import { isPii, num } from './model'

export function ColumnHeads({ columns }: { columns: ExportList['columns'] }) {
  return (
    <ol className="ex-head">
      {columns.map((c) => (
        <li key={`${c.kind}-${c.key}`}>
          {c.header}
          {isPii(c) && <small>個資</small>}
        </li>
      ))}
    </ol>
  )
}

export function ColumnsCard({ e }: { e: ExportList }) {
  if (e.status === 'EXPIRED' || !e.counts) {
    return (
      <section className="card">
        <h2 className="sup-q">{e.status === 'EXPIRED' ? '當時的欄位' : '你勾的欄位'}</h2>
        <ColumnHeads columns={e.columns} />
      </section>
    )
  }
  const { exported, identifiers } = e.counts
  const ids = e.columns.filter((c) => c.kind === 'IDENTIFIER')
  const attributes = e.columns.filter((c) => c.kind === 'ATTRIBUTE')
  return (
    <section className="card">
      <h2 className="sup-q">名單裡的欄位</h2>
      <table className="ex-coltab">
        <caption className="sr">每種聯絡方式各有幾人</caption>
        <thead>
          <tr>
            <th scope="col">聯絡方式</th>
            <th scope="col">有</th>
            <th scope="col">留空</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((c) => {
            const people = identifiers.find((i) => i.type === c.key)?.people ?? 0
            return (
              <tr key={c.key}>
                <td>{c.header}</td>
                <td>{num(people)}</td>
                <td>{num(Math.max(0, exported - people))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {attributes.length > 0 && (
        <>
          <p className="ex-also">附上的資料</p>
          <ColumnHeads columns={attributes} />
        </>
      )}
      <p className="muted">客戶沒有填的也留空。檔案裡都是沒有遮罩的原值。</p>
    </section>
  )
}

export function Advanced({ e }: { e: ExportList }) {
  return (
    <details className="adv ex-adv">
      <summary>進階資訊</summary>
      <dl className="kv">
        <dt>匯出 ID</dt>
        <dd className="mono">{e.export_id}</dd>
        <dt>受眾 ID</dt>
        <dd className="mono">{e.segment_id}</dd>
      </dl>
    </details>
  )
}
