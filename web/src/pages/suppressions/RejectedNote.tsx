// 送出被拒絕（400、不是角色問題的 403）：之前有結果不明的，就不能說整件事沒送出
import type { ApiError } from '../../api/client'
import { Note } from './Note'

export function RejectedNote({ error, earlier, verb }: { error: ApiError; earlier: boolean; verb: string }) {
  return earlier ? (
    <Note tone="warn" error={error}>
      <b>這次沒有送出。</b>先前那一次的結果還沒看到，可以再按一次，不會重複{verb}。
    </Note>
  ) : (
    <Note error={error}>沒有送出，請重新整理再試一次。</Note>
  )
}
