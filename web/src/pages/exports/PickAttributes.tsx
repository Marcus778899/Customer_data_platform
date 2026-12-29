// 還要附上哪些資料：依敏感等級分組，高度敏感只列不能勾（設計稿 en-*、定案 1.1）
import { useState } from 'react'
import type { FieldDefinition } from '../../api/types'
import { AppLink } from '../../components/AppLink'
import { LucideIcon } from '../../components/LucideIcon'
import { fieldName, MAX_ATTRIBUTES } from './create'
import { LoadError } from './LoadError'
import { LoginTrouble, Trouble } from './Trouble'
import type { useAttributes } from './useAttributes'
import { isForbidden, type LoginCheck } from './model'

const LEVEL = { PUBLIC: '一般', INTERNAL: '內部', PII: '', RESTRICTED: '' } as const

export function PickAttributes({
  attributes,
  locked,
  onLogin,
}: {
  attributes: ReturnType<typeof useAttributes>
  locked: boolean
  onLogin: () => Promise<LoginCheck>
}) {
  const [find, setFind] = useState('')
  const { list, groups, error, picked, dropped, reload, toggle } = attributes
  const full = picked.length >= MAX_ATTRIBUTES
  const wanted = find.trim().toLowerCase()
  const match = (f: FieldDefinition) => fieldName(f).toLowerCase().includes(wanted)
  const plain = groups.plain.filter(match)
  const pii = groups.pii.filter(match)
  const restricted = groups.restricted.filter(match)

  const row = (f: FieldDefinition) => {
    const note = f.description || f.allowed_values.join('、')
    return (
      <label className="ex-row" key={f.field_id}>
        <input
          type="checkbox"
          checked={picked.includes(f.field_id)}
          disabled={locked || (full && !picked.includes(f.field_id))}
          onChange={() => toggle(f.field_id)}
        />
        <b>{fieldName(f)}</b>
        <small className="lv">{LEVEL[f.sensitivity]}</small>
        {note && <small className="many">{note}</small>}
      </label>
    )
  }

  let body
  if (error) {
    body =
      error.status === 401 ? (
        <LoginTrouble onLogin={onLogin} onIn={reload} />
      ) : isForbidden(error) ? (
        <Trouble title="你的角色已經不能看這裡。" onRetry={reload} />
      ) : (
        <LoadError title="暫時讀不到欄位" text="不附資料也可以先匯出聯絡方式。" error={error} onRetry={reload} />
      )
  } else if (!list) {
    body = (
      <div className="ex-box" role="status" aria-busy="true">
        <span className="sr">載入中</span>
        <span className="skel" />
        <span className="skel" />
        <span className="skel" />
      </div>
    )
  } else if (list.length === 0) {
    body = (
      <p className="muted">
        還沒有啟用任何客戶欄位，名單只會有聯絡方式。要附資料，先到<AppLink to="/fields">欄位管理</AppLink>啟用。
      </p>
    )
  } else {
    body = (
      <>
        <p className="muted">預設都不勾。給得愈少，外流時影響愈小。</p>
        <div className="ex-find">
          <input type="search" aria-label="找欄位" placeholder="找欄位" value={find} onChange={(e) => setFind(e.target.value)} />
          <p role="status">
            已勾 <b className="num">{picked.length}</b> 個，{full ? '到上限了，要換請先取消別的' : `最多 ${MAX_ATTRIBUTES} 個`}
          </p>
        </div>
        <div className="ex-box">
          {plain.length > 0 && (
            <>
              <p className="ex-grp">一般與內部</p>
              {plain.map(row)}
            </>
          )}
          {pii.length > 0 && (
            <>
              <p className="ex-grp">
                <small className="ex-pii">個資</small>
                <span>對方真的用得到才勾</span>
              </p>
              {pii.map(row)}
            </>
          )}
          {restricted.length > 0 && (
            <>
              <p className="ex-grp">
                高度敏感，不能匯出<span>真的要給，得先到「欄位管理」把敏感等級調低</span>
              </p>
              {restricted.map((f) => {
                const justNow = dropped?.restricted.includes(fieldName(f))
                return (
                  <div className={`ex-row no${justNow ? ' bad' : ''}`} key={f.field_id}>
                    <LucideIcon name="lock" />
                    <span>{fieldName(f)}</span>
                    <span className="lv">不能匯出</span>
                    {justNow ? (
                      <small className="many">
                        <span className="err-text">剛被改成高度敏感，已經幫你取消</span>
                      </small>
                    ) : (
                      f.description && <small className="many">{f.description}</small>
                    )}
                  </div>
                )
              })}
            </>
          )}
          {plain.length + pii.length + restricted.length === 0 && (
            <p className="ex-none">沒有叫「{find}」的欄位。只列得出使用中的客戶欄位。</p>
          )}
        </div>
      </>
    )
  }
  return (
    <fieldset className="ex-pick ex-attrs">
      <legend>還要附上哪些資料</legend>
      {body}
    </fieldset>
  )
}
