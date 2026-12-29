// 放、收回送出後沒有成功時的那一句（設計稿 ob-errors）
import type { ApiError } from '../../api/client'
import { Note } from '../suppressions/Note'
import type { Failure } from './model'
import { ReqId } from './ReqId'

export type Verb = '放成' | '收回' | '移除'

export interface Failed {
  kind: Exclude<Failure, 'redirect'>
  error: ApiError
  /** 這之前有過結果不明：只能說「這次」沒有 */
  wasUnsure: boolean
  name: string
}

export function FailureNote({
  failed,
  verb,
  refreshed = false,
}: {
  failed: Failed
  verb: Verb
  /** 帳號清單已經重讀回來 */
  refreshed?: boolean
}) {
  const { kind, error, name, wasUnsure } = failed
  const not = `${wasUnsure ? '這次' : ''}沒有${verb}`
  if (kind === 'unsure') {
    const server = error.status !== 0
    return (
      <div className="msg error dlg-msg" role="alert">
        <p>
          <b>
            {server ? '伺服器暫時無法回應' : '連線中斷'}，不確定有沒有{verb}。
          </b>
          再按一次就好，不會重複留紀錄。
          <ReqId error={error} />
        </p>
      </div>
    )
  }
  const act = verb === '放成' ? '放到出件區' : verb
  return (
    <Note tone={kind === 'expired' ? 'warn' : 'error'}>
      {kind === 'forbidden' && (
        <>
          <b>
            {not}，你的角色已經不能{act}。
          </b>
          要{verb === '放成' ? '放' : verb}請找管理員。
        </>
      )}
      {kind === 'noReader' && (
        <>
          <b>
            {not}，找不到 {name}。
          </b>
          可能剛被刪除或改名{refreshed ? '，清單已經更新' : ''}。
        </>
      )}
      {kind === 'revoked' && (
        <>
          <b>
            {not}，{name} 剛被撤銷，
          </b>
          已經不能登入。
        </>
      )}
      {kind === 'expired' && (
        <>
          <b>{not}，這份名單剛剛到期，</b>內容不能再讀。需要的話再匯出一次。
        </>
      )}
      {kind === 'unusable' && (
        <>
          <b>{not}，這份名單現在不能用。</b>畫面可能是舊的。
        </>
      )}
      {kind === 'login' && <b>{not}，登入已經過期。</b>}
      {kind === 'rejected' && (
        <>
          <b>{not}。</b>請重新整理再試一次。
          <ReqId error={error} />
        </>
      )}
    </Note>
  )
}
