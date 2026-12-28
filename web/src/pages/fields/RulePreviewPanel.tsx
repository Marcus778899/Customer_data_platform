// 現在就會封鎖幾人；換欄位或值就重算，舊的人數不留
import type { ApiError } from '../../api/client'
import type { RulePreview } from '../../api/types'
import { RequestId } from '../../components/ui'
import { num } from '../entry-holds/model'
import { quotedText } from './ruleText'

export function RulePreviewPanel({
  preview,
  loading,
  error,
  values,
  boolean,
  onRetry,
}: {
  preview: RulePreview | undefined
  loading: boolean
  error: ApiError | undefined
  values: string[] | null
  boolean: boolean
  onRetry: () => void
}) {
  const share = preview && values && preview.with_value > 0 ? preview.matched / preview.with_value : null
  const percent = share === null ? '' : (share * 100).toFixed(1)
  // 400、403（角色以外）再算幾次都一樣
  const rejected = error && (error.status === 400 || error.status === 403)
  let big
  if (error) big = <strong className="none">{rejected ? '現在算不出來' : '算太久，現在沒有人數'}</strong>
  else if (loading) big = <strong className="none">計算中</strong>
  else if (!preview) big = <strong className="none">選好欄位和值，這裡會先算給你看</strong>
  else
    big = (
      <>
        <strong>{num(preview.matched)}</strong>
        <span>人</span>
      </>
    )
  return (
    <section className="ct" aria-label="現在會封鎖多少人" aria-live="polite">
      <div className="ct-top">
        <h2>現在就會封鎖</h2>
        <p className="ct-n">{big}</p>
        {loading && <span className="ct-busy">正在比對所有客戶</span>}
        {share !== null && (
          <>
            <div className="ct-bar" aria-hidden="true">
              <i style={{ width: `${percent}%` }} />
            </div>
            <p className="muted">
              有填這個欄位的 {num(preview!.with_value)} 人裡，{percent}% 算退訂。
            </p>
          </>
        )}
        {preview && preview.with_value === 0 && <p className="muted">現在沒有客戶填了這個欄位。指定後，資料一送進來就會封鎖。</p>}
      </div>
      {error && (
        <p className="ct-note err" role="alert">
          {rejected ? '沒有算出來，請重新整理再試一次。' : '還沒有封鎖任何人。'} <RequestId error={error} />
          {!rejected && (
            <>
              <br />
              <button type="button" className="btn secondary sm" onClick={onRetry}>
                再算一次
              </button>
            </>
          )}
        </p>
      )}
      {share !== null && share > 0.5 && (
        <p className="ct-note warn" role="status">
          <b>超過一半的人會被封鎖，是不是選反了？</b>有填的人裡，大多數都符合{quotedText(values!, boolean)}。
        </p>
      )}
      {preview && preview.matched > 0 && (
        <p className="ct-note">
          {preview.already_suppressed > 0 && `其中 ${num(preview.already_suppressed)} 人本來就在封鎖中。`}
          <b>之前由管理員解除過的人，只要現在符合，也會再被封鎖。</b>
        </p>
      )}
    </section>
  )
}
