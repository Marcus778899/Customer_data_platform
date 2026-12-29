// `/audience/{segment_id}/export`：勾選要給什麼、看少了誰、確認後做出一份名單（設計稿 en-*、ec-*）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listExports, listSuppressionRules } from '../../api/client'
import type { IdentifierType, NewExportBody } from '../../api/types'
import { shortTime } from '../../audience/time'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { Crumbs } from '../../components/Shell'
import { Skeleton } from '../../components/ui'
import { navigate } from '../../router'
import { useFetch } from '../../useFetch'
import { AdminOnly } from './AdminOnly'
import {
  canResend, changedBy, consentText, contentKey, droppedText, fieldName, flowText, IDENTIFIER_HEADERS, inOrder, isAuto, judgeRail, NOT_SENT, noticeText, runOf,
  type Content, type Said, type TextContext, type Why,
} from './create'
import { CreateDialog } from './CreateDialog'
import { LoadError } from './LoadError'
import { relogin } from './LoginButton'
import { isForbidden, num, uncheckedText } from './model'
import { PickAttributes } from './PickAttributes'
import { PickIdentifiers } from './PickIdentifiers'
import { Rail } from './Rail'
import { SaidBox } from './SaidBox'
import { LoginTrouble, Trouble } from './Trouble'
import { Unconfirmed } from './Unconfirmed'
import { useAttributes } from './useAttributes'
import { useCreate } from './useCreate'
import { usePreview } from './usePreview'
import { useSource } from './useSource'
import { useStay } from './useStay'

export function ExportCreatePage({ id }: { id: string }) {
  return (
    <AdminOnly>
      <Create id={id} />
    </AdminOnly>
  )
}

/** 「再做一次」帶過來的上次勾的欄位；直接開網址、格式不對就沒有 */
interface Before {
  header: string
  field_id: string | null
}
function lastColumns(state: unknown): Before[] {
  const columns = (state as { columns?: unknown } | null)?.columns
  if (!Array.isArray(columns)) return []
  const ok = columns.every((c) => typeof (c as Before | null)?.header === 'string')
  return ok ? (columns as Before[]) : []
}

const focusOnMount = (el: HTMLHeadingElement | null) => el?.focus()

function Deleted({ exportsPath, unconfirmed }: { exportsPath: string; unconfirmed: boolean }) {
  return (
    <div className="card msg">
      <h1 className="h1-card" tabIndex={-1} ref={focusOnMount}>
        這個受眾已經被刪除
      </h1>
      <p>
        不能再匯出新的名單。<span className="nw">以前匯出過的名單和紀錄</span>
        <span className="nw">不受影響。</span>
      </p>
      {unconfirmed && <p>先前送出的那一次可能已經做成，請到匯出紀錄看。</p>}
      <p>
        <AppLink className="btn secondary" to={exportsPath}>
          看匯出紀錄
        </AppLink>
      </p>
    </div>
  )
}

function Create({ id }: { id: string }) {
  const { user } = useAuth()
  const page = useStay()
  const { stay } = page
  const source = useSource(id, page)
  const [chosen, setChosen] = useState<ReadonlySet<IdentifierType>>(new Set())
  const identifiers = useMemo(() => inOrder(chosen), [chosen])
  const preview = usePreview(id, identifiers, page)
  const attributes = useAttributes(page)
  const counts = useFetch(
    useCallback(() => listExports({ segment_id: id, limit: 100 }, { redirectOn401: stay.redirectOn401, pageOn403: false }), [id, stay]),
  )
  const rules = useFetch(useCallback(() => listSuppressionRules('ACTIVE', stay), [stay]))
  /** 頁面上方的說明，只留最新的一則 */
  const [notice, setNotice] = useState<Why | { kind: 'version' } | null>(null)
  const [missing, setMissing] = useState(false)
  const [again] = useState(() => lastColumns(window.history.state))

  const onAuto = (why: Why) => {
    setNotice(why)
    attributes.clearDropped()
    if (why.kind === 'conflict') {
      void source.reread()
      preview.reset()
    }
    if (why.kind === 'invalid') attributes.reload()
  }
  const create = useCreate(id, user.user_id, page, onAuto)
  const { flow, dialog } = create
  const run = runOf(flow)
  const blockedAuto = flow.step === 'blocked' && isAuto(flow.why)

  const data = preview.current?.data
  const { follow } = source
  const { recompute } = preview
  useEffect(() => {
    if (follow(data)) recompute(300)
  }, [data, follow, recompute])

  // 條件句換版了：寫誰改的（409 的那一句已經包含這件事）
  const [seen, setSeen] = useState(0)
  if (source.changes !== seen) {
    setSeen(source.changes)
    if (notice?.kind !== 'conflict') {
      setNotice({ kind: 'version' })
      attributes.clearDropped()
    }
  }

  const exportsPath = `/exports?segment_id=${encodeURIComponent(id)}`
  const previewError = preview.current?.error
  const deleted = create.deleted || source.deleted || previewError?.status === 404

  // 焦點掉到頁首才移到固定標題；別的地方有焦點就不動
  const h1 = useRef<HTMLHeadingElement | null>(null)
  const setH1 = useCallback((el: HTMLHeadingElement | null) => {
    h1.current = el
    el?.focus()
  }, [])
  useEffect(() => {
    if (!dialog && document.activeElement === document.body) h1.current?.focus({ preventScroll: true })
  })
  const rail = useRef<HTMLHeadingElement>(null)
  const firstBox = useRef<HTMLInputElement>(null)

  if (deleted) return <Deleted exportsPath={exportsPath} unconfirmed={run !== null} />
  const { audience } = source
  if (!audience) {
    if (!source.error) return <Skeleton lines={5} />
    return <LoadError title="暫時讀不到這個受眾" error={source.error} onRetry={() => void source.retryFirst()} />
  }

  const onLogin = () => relogin(page.loginStay)
  const checked = identifiers.length > 0
  const version = audience.version
  const verdict = judgeRail({
    previewError,
    rereadFailed: !!source.rereadError,
    waiting: source.reading || !preview.current || (!!data && data.segment_version !== version),
    checked,
    counts: data?.counts,
  })
  const shownData = data ?? preview.last?.data
  const shownIdentifiers = data ? identifiers : (preview.last?.identifiers ?? [])
  const now: NewExportBody = {
    segment_id: id,
    segment_version: version,
    identifiers,
    attributes: attributes.ordered.map((f) => f.field_id),
  }
  const columns = [
    ...identifiers.map((t) => ({ header: IDENTIFIER_HEADERS[t], pii: true, attribute: false })),
    ...attributes.ordered.map((f) => ({ header: fieldName(f), pii: f.sensitivity === 'PII', attribute: true })),
  ]
  const ruleCount = rules.data ? rules.data.items.length : rules.error ? 'failed' : null
  const ctx: TextContext = {
    name: audience.name,
    audience: {
      version,
      who: audience.updated_by?.display_name ?? '',
      phase: source.rereadError ? 'failed' : source.reading ? 'reading' : 'read',
    },
    fields: {
      phase: attributes.loading ? 'reading' : attributes.error ? 'failed' : 'read',
      dropped: attributes.dropped,
    },
    now: contentKey(dialog?.content.body ?? now),
  }
  const said = flowText(flow, ctx)

  const toggle = (type: IdentifierType) => {
    setMissing(false)
    setChosen((set) => {
      const next = new Set(set)
      if (!next.delete(type)) next.add(type)
      return next
    })
  }

  const openDialog = () => {
    const counted = verdict.kind === 'tooSlow' ? null : data!.counts
    const content: Content = {
      body: now,
      people: counted?.exported ?? null,
      consentUnknown: counted?.consent_unknown ?? 0,
      headers: columns.map((c) => c.header),
      pii: columns.filter((c) => c.pii).map((c) => c.header),
    }
    setNotice(null)
    attributes.clearDropped()
    create.open(content)
  }
  const onExport = () => {
    if (verdict.enabled) return openDialog()
    if (!checked && (verdict.kind === 'none' || verdict.kind === 'wait' || verdict.kind === 'tooSlow')) {
      setMissing(true)
      firstBox.current?.focus()
    }
  }

  // ---------- 頁面上方：換版、409、欄位被取消 ----------
  let top: Said | null = null
  /** 右欄要寫的就是同一件事：放上方，右欄不重複 */
  const same = (kind: Why['kind']) => flow.step === 'blocked' && flow.why.kind === kind
  if (attributes.dropped && notice?.kind !== 'invalid') {
    // 409 那一次還沒開始的事，不因為後來點名欄位就不說
    const changed = notice?.kind === 'conflict' && !blockedAuto ? noticeText(notice, ctx) : null
    top = same('invalid')
      ? said
      : { tone: 'warn', lead: '', rest: droppedText(attributes.dropped) + (changed ? changed.lead + changed.rest : '') }
  } else if (notice?.kind === 'version') {
    top = same('conflict')
      ? said
      : {
          tone: 'warn',
          lead: `「${audience.name}」${changedBy(ctx.audience.who)}，`,
          rest: `現在是第 ${version} 版。條件已經換成新的，請先看過再匯出。勾選都還在。`,
        }
  } else if (notice) top = blockedAuto && notice === flow.why ? said : noticeText(notice, ctx)
  const conflictShown = top !== null && notice?.kind === 'conflict'

  const { rereadError } = source
  let reread = null
  if (rereadError) {
    const again = () => void source.reread()
    reread =
      rereadError.status === 401 ? (
        <LoginTrouble onLogin={onLogin} onIn={again} />
      ) : (
        <Trouble
          title={
            isForbidden(rereadError)
              ? '你的角色已經不能看這裡。'
              : conflictShown
                ? '讀不到新的條件。'
                : `「${audience.name}」剛被改過，但現在讀不到新的條件。`
          }
          onRetry={again}
        />
      )
  }

  // ---------- 還沒確認時的那一塊 ----------
  let unconfirmedBox = null
  if (run) {
    const login = (flow.step === 'unsure' && flow.how === 'login') || (flow.step === 'blocked' && flow.why.kind === 'login')
    const lookup = flow.step === 'unsure' && !login
    unconfirmedBox = (
      <Unconfirmed
        said={blockedAuto && top === said ? null : said}
        loginText={create.loginError && uncheckedText(create.loginError)}
        label={login ? '重新登入' : lookup ? '查結果' : '再送一次'}
        enabled={login || lookup || canResend(verdict)}
        busy={create.doing !== null}
        onClick={() => (login ? create.login(now) : lookup ? create.check(now) : openDialog())}
      />
    )
  }

  const past = counts.data
  const pastCount = past ? (past.next_cursor ? '100 次以上' : past.items.length ? `${num(past.items.length)} 次` : '') : ''
  const fieldsRead = !attributes.loading && !attributes.error ? attributes.list : undefined
  const unusable = (c: Before) =>
    !!c.field_id && !!fieldsRead && !fieldsRead.some((f) => f.field_id === c.field_id && f.sensitivity !== 'RESTRICTED')
  const audiencePath = `/audience/${encodeURIComponent(id)}`
  const unsure = flow.step === 'unsure'

  return (
    <>
      <Crumbs items={[{ label: '受眾', to: '/audience' }, { label: audience.name, to: audiencePath }, { label: '匯出名單' }]} />
      <div className="pagehead">
        <div>
          <h1 tabIndex={-1} ref={setH1}>
            匯出「{audience.name}」的名單
          </h1>
        </div>
      </div>
      {top && (
        <div className="ex-notice">
          <SaidBox said={top} where="page" />
        </div>
      )}
      {reread}
      <div className={`ex-src${source.reading && source.sentence ? ' stale' : ''}`}>
        {source.sentence ? (
          <p className="say">{source.sentence}</p>
        ) : source.namesFailed ? (
          source.nameCode === 401 ? (
            <LoginTrouble onLogin={onLogin} onIn={source.reloadNames} />
          ) : source.nameCode === 403 ? (
            <Trouble title="你的角色已經不能看這裡。" onRetry={source.reloadNames} />
          ) : (
            <Trouble title="暫時寫不出這個受眾的條件。" onRetry={source.reloadNames}>
              {' '}
              <AppLink to={audiencePath}>看受眾</AppLink>
            </Trouble>
          )
        ) : (
          <div role="status" aria-busy="true">
            <span className="sr">載入中</span>
            <span className="skel" />
            <span className="skel" />
          </div>
        )}
        <p>
          第 {version} 版，{audience.updated_by?.display_name ?? '管理金鑰'}
          {shortTime(audience.updated_at)} 修改。
          {pastCount && (
            <>
              這個受眾匯出過 {pastCount}，<AppLink to={exportsPath}>看紀錄</AppLink>
            </>
          )}
        </p>
        {again.length > 0 && (
          <p>上次勾了：{again.map((c) => `${c.header}${unusable(c) ? '（現在不能匯出）' : ''}`).join('、')}。</p>
        )}
      </div>
      <div className="au-ed">
        <div>
          <PickIdentifiers
            picked={chosen}
            counts={previewError ? undefined : shownData?.counts}
            computing={!preview.current}
            missing={missing}
            locked={unsure}
            first={firstBox}
            onToggle={toggle}
          />
          <PickAttributes attributes={attributes} locked={unsure} onLogin={onLogin} />
        </div>
        <div className="au-side">
          <Rail
            segmentId={id}
            heading={rail}
            verdict={verdict}
            data={shownData}
            dataIdentifiers={shownIdentifiers}
            error={previewError}
            checked={checked}
            computing={!preview.current}
            consent={shownData ? consentText(shownData.counts.consent_unknown, shownData.counts.exported, ruleCount) : 'none'}
            columns={columns}
            unconfirmed={run !== null || create.doing !== null}
            unconfirmedBox={unconfirmedBox}
            onExport={onExport}
            onRecount={() => recompute()}
            onLogin={onLogin}
          />
        </div>
      </div>
      <div className="au-dock">
        <p>
          會放進名單
          <br />
          {previewError ? (
            '沒有算出來'
          ) : verdict.kind === 'wait' || !data ? (
            '計算中'
          ) : !checked ? (
            '先勾聯絡方式'
          ) : (
            <>
              <strong>{num(data.counts.exported)}</strong> 人
            </>
          )}
        </p>
        <button
          type="button"
          className="btn secondary"
          onClick={() => {
            rail.current?.focus({ preventScroll: true })
            rail.current?.scrollIntoView({ block: 'start' })
          }}
        >
          {checked && !previewError ? '看少了誰' : '看怎麼算'}
        </button>
      </div>
      {dialog && (
        <CreateDialog
          name={audience.name}
          flow={flow}
          said={dialog.confirming && !run ? (create.notSent ? NOT_SENT : null) : said}
          dialog={dialog}
          doing={create.doing}
          loginText={create.loginError && uncheckedText(create.loginError)}
          on={{
            leave: create.leave,
            send: create.send,
            check: () => create.check(now),
            login: () => create.login(now),
            find: create.findPreparing,
            toExports: () => navigate(exportsPath),
            toAudiences: () => navigate('/audience'),
          }}
        />
      )}
    </>
  )
}
