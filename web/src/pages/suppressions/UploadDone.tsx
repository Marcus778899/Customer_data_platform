// 加入完成
import { useEffect, useRef } from 'react'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { num } from '../entry-holds/model'
import { nounOf } from './nouns'
import type { Done } from './useUpload'

export function UploadDone({ done, onAgain }: { done: Done; onAgain: () => void }) {
  const h2 = useRef<HTMLHeadingElement>(null)
  useEffect(() => h2.current?.focus(), [])
  const { batch, result, found } = done
  const verdict = found?.verdict ?? 'added'
  const many = found && found.count > 1 ? `剛才送出的，上傳紀錄裡一共查到 ${num(found.count)} 批。` : null
  // 多批或分不出時，單看一批沒有用
  const toImports = many !== null || verdict === 'unclear'
  const added = `已加入 ${num(batch.added)} ${nounOf(batch.type)}`
  return (
    <div className="sup-up">
      <section className={`sup-done${verdict === 'added' ? '' : ' warn'}`} role="status">
        <LucideIcon name={verdict === 'added' ? 'circle-check' : 'circle-alert'} />
        <div>
          <h2 tabIndex={-1} ref={h2}>
            {verdict === 'added' ? added : verdict === 'earlier' ? `先前送出的名單${added}` : '有名單加入了，認不出是哪一份'}
          </h2>
          {verdict === 'earlier' && <p>跟你最後填的不一樣：最後那一份還不在上傳紀錄裡。要加入，請按「再上傳一份」，重新選檔。</p>}
          {verdict === 'unclear' && (
            <>
              <p>你送出過內容不同的名單，但檔名、說明和人數都一樣，從上傳紀錄分不出來。</p>
              <p>
                請到上傳紀錄按「看這一批」對照。還是分不出來，就把最後那一份再上傳一次：已經封鎖的人不受影響，只會多一批紀錄。
              </p>
            </>
          )}
          {result ? (
            <p>
              {num(result.matched)} 個是現在的客戶，從現在起收不到行銷訊息。{num(result.unmatched)}{' '}
              個還不認得，已經記住；之後資料進來就自動封鎖。
            </p>
          ) : (
            verdict === 'added' && !many && <p>上傳紀錄裡查得到這一批。</p>
          )}
          {many && <p>{many}</p>}
          <p className="muted">傳錯了？到「上傳紀錄」請管理員整批解除。</p>
          <div className="row">
            <AppLink
              className="btn"
              to={toImports ? '/suppressions?tab=imports' : `/suppressions?import_id=${encodeURIComponent(batch.import_id)}`}
            >
              {toImports ? '到上傳紀錄查看' : '看這一批'}
            </AppLink>
            <button type="button" className="btn secondary" onClick={onAgain}>
              再上傳一份
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
