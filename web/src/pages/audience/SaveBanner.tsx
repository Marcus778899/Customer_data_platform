// 儲存沒成功時頁首的說明；內容一律留在畫面上
import { shortTime } from '../../audience/time'
import { AppLink } from '../../components/AppLink'

export type SaveProblem =
  | { kind: 'blocked'; title: string; lines: { key: string; no: string; text: string }[] }
  | { kind: 'conflict'; by: string | null; at: string | null }
  | { kind: 'deleted' }
  | { kind: 'failed'; message: string }

export function SaveBanner({
  problem,
  onShow,
  onCopy,
  copied,
  onReload,
  onSaveAs,
}: {
  problem: SaveProblem
  onShow: (key: string) => void
  onCopy: () => void
  copied: boolean
  onReload: () => void
  onSaveAs: () => void
}) {
  if (problem.kind === 'conflict') {
    return (
      <div className="msg warn banner" role="alert">
        <div>
          <p>
            <strong>
              {problem.by ?? '其他人'}
              {problem.at ? ` 在 ${shortTime(problem.at)}` : ''} 改過這個受眾
            </strong>
          </p>
          <p>你的修改還沒儲存。載入最新內容後，再把你的修改加回去。</p>
        </div>
        <div className="acts">
          <button type="button" className="btn secondary sm" onClick={onCopy}>
            {copied ? '已複製' : '複製我的條件說明'}
          </button>
          <button type="button" className="btn secondary sm" onClick={onReload}>
            載入最新內容
          </button>
        </div>
      </div>
    )
  }
  if (problem.kind === 'deleted') {
    return (
      <div className="msg error banner" role="alert">
        <div>
          <p>
            <strong>這個受眾已經被刪除</strong>
          </p>
          <p>你的修改還在畫面上。可以另存成新的受眾。</p>
        </div>
        <div className="acts">
          <button type="button" className="btn secondary sm" onClick={onSaveAs}>
            另存成新受眾
          </button>
          <AppLink className="btn secondary sm" to="/audience">
            回受眾列表
          </AppLink>
        </div>
      </div>
    )
  }
  if (problem.kind === 'failed') {
    return (
      <div className="msg error banner" role="alert">
        <p>{problem.message}</p>
      </div>
    )
  }
  const card = problem.lines.find((l) => l.no)
  return (
    <div className="msg error banner" role="alert">
      <div>
        <p>
          <strong>{problem.title}</strong>
        </p>
        {problem.lines.map((l) => (
          <p key={l.key}>
            {l.no && `條件 ${l.no}：`}
            {l.text}
          </p>
        ))}
      </div>
      {card && (
        <div className="acts">
          <button type="button" className="btn secondary sm" onClick={() => onShow(card.key)}>
            看條件 {card.no}
          </button>
        </div>
      )}
    </div>
  )
}
