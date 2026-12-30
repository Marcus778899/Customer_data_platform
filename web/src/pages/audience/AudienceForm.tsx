// 新增、編輯受眾：左邊條件、右邊人數與樣本
import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, createAudience, getAudience, updateAudience } from '../../api/client'
import type { Audience, Definition } from '../../api/types'
import { ConditionSection } from '../../audience/ConditionSection'
import { EditorContext, type Editor } from '../../audience/context'
import { count, CountCard } from '../../audience/CountCard'
import {
  build,
  countLeaves,
  emptyDefinition,
  fromDefinition,
  MAX_LEAVES,
  numbering,
  patchNode,
  removeNode,
  snapshot,
  stable,
  type DefinitionDraft,
  type Draft,
  type GroupDraft,
} from '../../audience/draft'
import { Exclusions } from '../../audience/Exclusions'
import { ErrorLine } from '../../audience/FieldError'
import { Hero } from '../../audience/Hero'
import { SampleDialog } from '../../audience/SampleDialog'
import { SamplePanel } from '../../audience/SamplePanel'
import { describe, sentenceText } from '../../audience/say'
import { serverErrors, type ServerErrors } from '../../audience/serverErrors'
import { namesOf, useDictionary } from '../../audience/useDictionary'
import { useEstimate } from '../../audience/useEstimate'
import { usesRestricted } from '../../audience/why'
import { useAuth } from '../../auth'
import { AppLink } from '../../components/AppLink'
import { showFlash } from '../../components/Flash'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { isForbidden } from '../exports/model'
import { LeaveDialog } from './LeaveDialog'
import { SaveBanner, type SaveProblem } from './SaveBanner'
import { useLeaveGuard } from './useLeaveGuard'
import { VersionDialog } from './VersionDialog'

interface Form {
  name: string
  description: string
  conditions: DefinitionDraft
}
const initialForm = (audience: Audience | null): Form => ({
  name: audience?.name ?? '',
  description: audience?.description ?? '',
  conditions: audience ? fromDefinition(audience.definition) : emptyDefinition(),
})

/** 移除後焦點要去哪一張：同一層的下一個、上一個、外層那一組，或整棵空了（A15-3）；要用移除前的樹算 */
export function focusAfterRemove(root: GroupDraft, key: string): { card: string } | 'empty' | null {
  // 往組裡、也往「只算某些事件」的篩選裡找
  const walk = (group: GroupDraft, inner: boolean): { card: string } | 'empty' | null => {
    const at = group.children.findIndex((c) => c.key === key)
    if (at >= 0) {
      const next = group.children[at + 1] ?? group.children[at - 1]
      if (next) return { card: next.key }
      return inner ? { card: group.key } : 'empty'
    }
    for (const child of group.children) {
      const sub = child.kind === 'group' ? child : child.kind === 'behavior' ? child.filter : null
      const found = sub && walk(sub, true)
      if (found) return found
    }
    return null
  }
  return walk(root, false)
}

/** 移除、復原之後的焦點：某一張（或列、組）、整棵空了的第一個選項、排除區的加入鈕 */
type FocusTo = { card: string } | { at: 'start' | 'exclude' }
const FIELDS = 'select:not(:disabled), input:not(:disabled)'

function focusTarget(to: FocusTo): { box: Element | null; target: HTMLElement | null } {
  const find = (box: Element | null, selector: string) => box?.querySelector<HTMLElement>(selector) ?? null
  if ('at' in to) {
    const box = document.querySelector(to.at === 'start' ? '.au-starts' : '.au-ex')
    return { box, target: find(box, to.at === 'start' ? '.au-start' : '.au-add button') }
  }
  const box = document.querySelector(`[data-card="${to.card}"]`)
  return { box, target: find(box, FIELDS) ?? find(box, '.au-add button') }
}

export function AudienceForm({ audience, onReload }: { audience: Audience | null; onReload: () => void }) {
  const { user } = useAuth()
  const dict = useDictionary()
  const [initial] = useState(() => initialForm(audience))
  const [form, setForm] = useState(initial)
  const [undo, setUndo] = useState<{ label: string; conditions: DefinitionDraft; key: string } | null>(null)
  const [asked, setAsked] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [problem, setProblem] = useState<SaveProblem | null>(null)
  const [rejected, setRejected] = useState<ServerErrors | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState<{ leaveTo?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [sampling, setSampling] = useState(false)
  const [focus, setFocus] = useState<FocusTo | null>(null)
  const h1 = useRef<HTMLHeadingElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  const names = namesOf(dict, audience?.references)
  const look = { field: names.field, zone: dict.zone }
  const built = build(form.conditions, look)
  const changedConditions = snapshot(form.conditions) !== snapshot(initial.conditions)
  // 條件沒改就原樣送回，版本才不會平白加一
  const definition = audience && !changedConditions ? audience.definition : built.definition
  const dirty = snapshot(form) !== snapshot(initial)
  const guard = useLeaveGuard(dirty)

  const gone = problem?.kind === 'deleted'
  const { estimate, sample } = useEstimate(definition, gone ? undefined : audience?.segment_id)

  const numbers = useMemo(() => numbering(form.conditions.root), [form.conditions.root])
  const current = definition ? stable(definition) : ''
  const failure = estimate.error ?? sample.error
  const about = estimate.errorBody ?? sample.errorBody
  const trial =
    failure && about && (failure.status === 400 || failure.code === 'AUDIENCE_CYCLE') ? serverErrors(failure, about, built.paths) : null
  const shownErrors = [trial, rejected].filter((e): e is ServerErrors => e !== null && e.definition === current)
  const errors = new Map(shownErrors.flatMap((e) => [...e.byKey]))
  const general = shownErrors.map((e) => e.detail).find(Boolean)

  const cards = form.conditions.root.children.length
  const full = countLeaves(form.conditions.root) >= MAX_LEAVES

  function change(patch: Partial<Form>) {
    setForm((f) => ({ ...f, ...patch }))
    if (problem?.kind === 'blocked') setProblem(null)
  }
  function changeConditions(update: (c: DefinitionDraft) => DefinitionDraft) {
    setForm((f) => ({ ...f, conditions: update(f.conditions) }))
    setUndo(null)
    if (problem?.kind === 'blocked') setProblem(null)
  }
  const editor: Editor = {
    dict,
    names,
    isAdmin: user.role === 'ADMIN',
    selfId: audience?.segment_id,
    patch: (key, patch) => changeConditions((c) => ({ ...c, root: patchNode(c.root, key, patch) })),
    remove: (key, label) => {
      const to = focusAfterRemove(form.conditions.root, key)
      const before = form.conditions
      changeConditions((c) => ({ ...c, root: removeNode(c.root, key) }))
      setUndo({ label, conditions: before, key })
      if (to) setFocus(to === 'empty' ? { at: 'start' } : to)
    },
    problems: built.problems,
    errors,
    numbers,
    asked,
    full,
  }

  function add(item: Draft) {
    changeConditions((c) => ({ ...c, root: { ...c.root, children: [...c.root.children, item] } }))
    setFocus({ card: item.key })
  }

  useEffect(() => h1.current?.focus(), [])
  useEffect(() => {
    if (!focus) return
    const { box, target } = focusTarget(focus)
    // 沒有欄位也沒有「加入」鈕（選單載入失敗）：停在「復原」；連「復原」都沒有就停在那一張的第一顆鈕
    const fallback = document.querySelector<HTMLElement>('.au-undo button') ?? box?.querySelector<HTMLElement>('button')
    box?.scrollIntoView?.({ block: 'nearest' })
    ;(target ?? fallback)?.focus()
  }, [focus])

  // ---------- 儲存 ----------
  const notReady = [...built.problems.keys()]
  function validate(): boolean {
    if (!form.name.trim()) {
      setNameError('請填受眾名稱。')
      nameInput.current?.focus()
      return false
    }
    if (notReady.length || !definition) {
      setAsked(true)
      const lines = notReady.map((key) => {
        const p = built.problems.get(key)!
        const no = numbers.get(key) ?? ''
        const text = p.kind === 'bad' ? p.message : no ? '還沒填完。' : '要排除的受眾還沒選。'
        return { key, no, text }
      })
      setProblem({
        kind: 'blocked',
        title: notReady.length ? `還不能儲存，有 ${notReady.length} 個條件沒填好` : '還不能儲存，至少要一個填完的條件',
        lines,
      })
      if (notReady.length) setFocus({ card: notReady[0] })
      return false
    }
    return true
  }

  function save(leaveTo?: string) {
    if (saving || !validate()) return
    const running = audience?.used_by.journeys.some((j) => j.version !== null)
    const changed = audience && definition && stable(definition) !== stable(audience.definition)
    if (running && changed && !gone) setConfirm({ leaveTo })
    else void send(leaveTo, gone)
  }

  async function send(leaveTo: string | undefined, asNew: boolean) {
    if (!definition) return
    setConfirm(null)
    setSaving(true)
    if (!asNew) setProblem(null)
    setRejected(null)
    setNameError(null)
    const body = { name: form.name.trim(), description: form.description.trim() || null, definition }
    try {
      const saved =
        audience && !asNew
          ? await updateAudience(audience.segment_id, { version: audience.version, ...body })
          : await createAudience(body)
      showFlash(`已儲存「${saved.name}」`)
      guard.go(leaveTo ?? `/audience/${encodeURIComponent(saved.segment_id)}`)
    } catch (e) {
      setSaving(false)
      guard.stay()
      await failed(e instanceof ApiError ? e : new ApiError(0, null, null), definition, body.name)
    }
  }

  async function failed(error: ApiError, sent: Definition, name: string) {
    if (error.status === 401) return
    if (error.code === 'AUDIENCE_NAME_TAKEN') {
      setNameError(`已經有「${name}」，請換一個名稱。`)
      nameInput.current?.focus()
    } else if (error.code === 'AUDIENCE_CONFLICT' && audience) {
      const latest = await getAudience(audience.segment_id).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : undefined))
      if (latest === null) setProblem({ kind: 'deleted' })
      else setProblem({ kind: 'conflict', by: latest?.updated_by?.display_name ?? null, at: latest?.updated_at ?? null })
    } else if (error.status === 404 && audience) {
      setProblem({ kind: 'deleted' })
    } else if (error.code === 'VALIDATION_FAILED' || error.code === 'AUDIENCE_CYCLE') {
      // 路徑對的是送出去的那份條件
      const mapped = serverErrors(error, sent, built.paths)
      setRejected(mapped)
      const lines = [...mapped.byKey].map(([key, text]) => ({ key, no: numbers.get(key) ?? '', text }))
      if (mapped.detail) lines.push({ key: 'detail', no: '', text: mapped.detail })
      setProblem({
        kind: 'blocked',
        title: mapped.byKey.size ? `還不能儲存，有 ${mapped.byKey.size} 個條件要改` : '還不能儲存',
        lines,
      })
      if (lines[0]?.no) setFocus({ card: lines[0].key })
    } else {
      const message = isForbidden(error)
        ? '你的帳號沒有權限儲存這些條件。'
        : error.status === 403
          ? `沒有儲存，你填的內容還在，可以再按一次。${error.requestId ? `（請求編號 ${error.requestId}）` : ''}`
          : '沒有儲存成功，你填的內容還在。請再試一次。'
      setProblem({ kind: 'failed', message })
    }
  }

  const sentence = describe(form.conditions, names)
  const skipped = notReady.map((k) => numbers.get(k)).filter(Boolean)
  const note = !definition
    ? undefined
    : [
        skipped.length ? `條件 ${skipped.join('、')} 還沒填完，先不算進去。` : '',
        notReady.length > skipped.length ? '還有要排除的受眾沒選，先不算進去。' : '',
      ].join('') || undefined
  const empty = definition ? undefined : cards ? '條件還沒填完' : '還沒有條件'
  const state = saving
    ? { tone: 'busy', text: '儲存中…' }
    : problem?.kind === 'failed' || problem?.kind === 'conflict'
      ? { tone: 'err', text: '儲存失敗' }
      : dirty
        ? { tone: 'dirty', text: '有未儲存的變更' }
        : audience
          ? { tone: 'ok', text: '已儲存' }
          : { tone: 'new', text: '還沒儲存' }
  const cannotSave = saving || cards === 0
  // 新增時標題下那一行：缺什麼才能儲存。人數還在算不影響儲存，所以不寫
  const todo =
    cards === 0
      ? '加入至少一個條件才能儲存'
      : notReady.length || !definition
        ? '條件都填好才能儲存'
        : !form.name.trim()
          ? '再填名稱就能儲存'
          : '條件都填好了'
  const locked = user.role !== 'ADMIN' && !!definition && usesRestricted(definition, names.field)
  const back = audience ? `/audience/${encodeURIComponent(audience.segment_id)}` : '/audience'
  const retryAll = () => {
    estimate.retry()
    sample.retry()
  }

  return (
    <EditorContext.Provider value={editor}>
      <Crumbs
        items={
          audience
            ? [{ label: '受眾', to: '/audience' }, { label: audience.name, to: back }, { label: '編輯' }]
            : [{ label: '受眾', to: '/audience' }, { label: '新增受眾' }]
        }
      />
      {problem && (
        <SaveBanner
          problem={problem}
          copied={copied}
          onShow={(key) => setFocus({ card: key })}
          onCopy={() => void navigator.clipboard?.writeText(sentenceText(sentence)).then(() => setCopied(true), () => undefined)}
          onReload={onReload}
          onSaveAs={() => validate() && void send(undefined, true)}
        />
      )}
      <div className="editor au-editor">
        <div className="eh">
          <AppLink className="btn secondary icon back" to={back} aria-label={audience ? '返回受眾頁' : '返回受眾列表'}>
            <LucideIcon name="arrow-left" />
          </AppLink>
          <div className="nm">
            <h1 tabIndex={-1} ref={h1}>
              {audience ? audience.name : '新的受眾'}
            </h1>
            <p className="muted">{audience ? `第 ${audience.version} 版` : todo}</p>
          </div>
          <div className="acts2">
            <span className={`sv ${state.tone}`} role="status">
              {state.tone === 'dirty' && <span className="dot" aria-hidden="true" />}
              {state.text}
            </span>
            <button type="button" className="btn" aria-disabled={cannotSave || undefined} onClick={() => !cannotSave && save()}>
              {problem?.kind === 'failed' ? '重試儲存' : '儲存受眾'}
            </button>
          </div>
        </div>
      </div>
      <div className="au-meta">
        <div className="field">
          <label htmlFor="au-name">受眾名稱</label>
          <input
            id="au-name"
            ref={nameInput}
            type="text"
            maxLength={100}
            placeholder="例：半年沒回來買的老客戶"
            value={form.name}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'au-name-err' : undefined}
            onChange={(e) => {
              setNameError(null)
              change({ name: e.target.value })
            }}
          />
          <ErrorLine id="au-name-err" message={nameError} />
        </div>
        <div className="field">
          <label htmlFor="au-desc">說明（選填）</label>
          <input
            id="au-desc"
            type="text"
            maxLength={200}
            placeholder="給同事看的備註"
            value={form.description}
            onChange={(e) => change({ description: e.target.value })}
          />
        </div>
      </div>
      <div className="au-ed">
        <div>
          {cards > 0 && <Hero sentence={sentence} copy />}
          {general && !problem && <ErrorLine message={general} />}
          <ConditionSection
            root={form.conditions.root}
            onAdd={add}
            undo={undo?.label ?? null}
            onUndo={() => {
              if (!undo) return
              const conditions = undo.conditions
              setForm((f) => ({ ...f, conditions }))
              setUndo(null)
              setFocus({ card: undo.key })
            }}
          />
          <Exclusions
            items={form.conditions.exclusions}
            onChange={(exclusions) => {
              const before = form.conditions.exclusions
              changeConditions((c) => ({ ...c, exclusions }))
              // 新增、改選也會走到這裡；變少了才移焦點
              if (exclusions.length >= before.length) return
              const at = before.findIndex((x) => !exclusions.some((y) => y.key === x.key))
              const next = before[at + 1] ?? before[at - 1]
              setFocus(next ? { card: next.key } : { at: 'exclude' })
            }}
          />
        </div>
        <div className="au-side">
          <CountCard
            estimate={estimate.data}
            error={estimate.error}
            busy={estimate.busy}
            empty={empty}
            excluding={(estimate.definition?.exclusions.length ?? 0) > 0}
            note={note}
            onRetry={retryAll}
            canSave
            locked={locked ? { savedId: gone ? undefined : audience?.segment_id } : undefined}
          />
          {definition && (
            <SamplePanel
              sample={sample.data}
              definition={sample.definition}
              names={names}
              error={sample.error}
              total={estimate.data?.count}
              onRetry={sample.retry}
              onShuffle={sample.retry}
              editing
              locked={locked}
            />
          )}
        </div>
      </div>
      {definition && (
        <div className="au-dock">
          <p>
            會圈到
            <br />
            <strong>{estimate.data && !estimate.error ? count(estimate.data.count) : '—'}</strong> 人
          </p>
          <button type="button" className="btn secondary" onClick={() => setSampling(true)}>
            <LucideIcon name="users" />
            看樣本
          </button>
        </div>
      )}
      {sampling && sample.data && sample.definition && (
        <SampleDialog
          sample={sample.data}
          definition={sample.definition}
          names={names}
          total={estimate.data?.count}
          onShuffle={sample.retry}
          onClose={() => setSampling(false)}
        />
      )}
      {confirm && audience && (
        <VersionDialog audience={audience} onClose={() => setConfirm(null)} onConfirm={() => void send(confirm.leaveTo, false)} />
      )}
      {guard.to !== null && !confirm && (
        <LeaveDialog
          name={form.name.trim() || '新的受眾'}
          busy={saving}
          onStay={guard.stay}
          onDiscard={() => guard.go(guard.to!)}
          onSave={() => {
            const to = guard.to!
            guard.stay()
            save(to)
          }}
        />
      )}
    </EditorContext.Provider>
  )
}
