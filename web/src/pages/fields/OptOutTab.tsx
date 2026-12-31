// 退訂欄位頁籤（docs/ui/suppression.md of-*）
import { useState, type ReactNode } from 'react'
import { listFields, listSuppressionRules } from '../../api/client'
import type { SuppressionRule } from '../../api/types'
import { shortTime } from '../../audience/time'
import { LucideIcon } from '../../components/LucideIcon'
import { Crumbs } from '../../components/Shell'
import { ErrorBox, Skeleton } from '../../components/ui'
import { useFetch } from '../../useFetch'
import { num } from '../entry-holds/model'
import { BatchDialog } from '../suppressions/BatchDialog'
import { FIELD_AGAIN, fieldNotInUse } from '../suppressions/model'
import { StayFlash } from '../suppressions/StayFlash'
import { PageHead } from './PageHead'
import { RemoveRuleDialog } from './RemoveRuleDialog'
import { RuleCard } from './RuleCard'
import { SetRuleDialog } from './SetRuleDialog'
import { isBoolean, valueLabel } from './ruleText'

const MAX_RULES = 10
const loadRules = async () => {
  const [active, removed] = await Promise.all([listSuppressionRules('ACTIVE'), listSuppressionRules('REMOVED')])
  return { active: active.items, removed: removed.items.filter((r) => r.active_count > 0) }
}
const loadFields = () => listFields({ scope: 'PROFILE', status: ['ACTIVE', 'DISABLED'] })

type Open = { kind: 'set' } | { kind: 'remove'; rule: SuppressionRule } | { kind: 'lift'; rule: SuppressionRule }

export function OptOutTab({ tabs }: { tabs: ReactNode }) {
  const rules = useFetch(loadRules)
  const fields = useFetch(loadFields)
  const [open, setOpen] = useState<Open | null>(null)
  const [done, setDone] = useState<{ key: number; node: ReactNode } | null>(null)
  const active = rules.data?.active
  const removed = rules.data?.removed
  const full = (active?.length ?? 0) >= MAX_RULES
  const fieldOf = (r: SuppressionRule) => fields.data?.items.find((f) => f.field_id === r.field_id)

  const announce = (node: ReactNode) => setDone({ key: Date.now(), node })
  const close = (changed: boolean) => {
    setOpen(null)
    if (changed) {
      rules.reload()
      fields.reload()
    }
  }
  const add = () => !full && setOpen({ kind: 'set' })

  return (
    <>
      <Crumbs items={[{ label: '欄位管理', to: '/fields' }, { label: '退訂欄位' }]} />
      {done && (
        <StayFlash key={done.key} onClose={() => setDone(null)}>
          {done.node}
        </StayFlash>
      )}
      <PageHead
        title="欄位管理"
        lead="送進來的客戶資料裡，哪個欄位代表「不要收行銷訊息」？指定之後，資料一變成退訂，平台就自動封鎖那位客戶。"
        addLabel="指定退訂欄位"
        onAdd={add}
        primary
        off={full}
      />
      {tabs}
      {full && <p className="sup-why">最多 10 個退訂欄位。要換，先移除一個。</p>}
      {rules.loading && <Skeleton lines={4} />}
      {rules.error && <ErrorBox title="暫時無法載入退訂欄位。" error={rules.error} onRetry={rules.reload} />}
      {active && active.length === 0 && (
        <div className="card msg">
          <h2 className="sec">還沒有指定退訂欄位</h2>
          <p>送件資料裡如果有「同意行銷」「退訂日期」這類欄位，指定之後就不用再手動上傳名單。</p>
          <button type="button" className="btn" onClick={add}>
            <LucideIcon name="plus" />
            指定退訂欄位
          </button>
        </div>
      )}
      {active && active.length > 0 && (
        <ul className="holds">
          {active.map((r) => (
            <RuleCard
              key={r.rule_id}
              rule={r}
              field={fieldOf(r)}
              meta={[
                `${shortTime(r.created_at)} 指定`,
                r.created_by?.display_name ?? '管理金鑰',
                ...(fieldOf(r)?.status === 'DISABLED' ? ['欄位已停用，這裡照常作用'] : []),
              ]}
              action={
                <button
                  type="button"
                  className="btn secondary"
                  aria-label={`移除退訂欄位「${r.display_name}」`}
                  onClick={() => setOpen({ kind: 'remove', rule: r })}
                >
                  移除指定…
                </button>
              }
            />
          ))}
        </ul>
      )}
      {removed && removed.length > 0 && (
        <>
          <h2 className="sec" style={{ marginTop: 'var(--space-6)' }}>
            已經移除，但人還在封鎖中
          </h2>
          <ul className="holds">
            {removed.map((r) => (
              <RuleCard
                key={r.rule_id}
                rule={r}
                field={fieldOf(r)}
                meta={[
                  ...(r.removed_at ? [`${shortTime(r.removed_at)} 移除`] : []),
                  r.removed_by?.display_name ?? '管理金鑰',
                ]}
                action={
                  <button
                    type="button"
                    className="btn secondary"
                    aria-label={`整批解除「${r.display_name}」封鎖的 ${num(r.active_count)} 人`}
                    onClick={() => setOpen({ kind: 'lift', rule: r })}
                  >
                    整批解除…
                  </button>
                }
              />
            ))}
          </ul>
        </>
      )}

      {open?.kind === 'set' && (
        <SetRuleDialog
          used={active ?? []}
          onClose={close}
          onDone={(made, previewed) => {
            close(true)
            announce(
              <>
                <b>
                  已指定「{made.display_name}」，封鎖了 {num(made.active_count)} 人。
                </b>
                {made.active_count !== previewed && `資料在這段時間有變動，跟預覽的 ${num(previewed)} 人不同。`}
              </>,
            )
          }}
        />
      )}
      {open?.kind === 'remove' && (
        <RemoveRuleDialog
          rule={open.rule}
          onClose={close}
          onDone={(rule) => {
            close(true)
            announce(
              <>
                <b>已移除「{rule.display_name}」。</b>
                {rule.active_count > 0 && `${num(rule.active_count)} 人仍在封鎖中，列在下方。`}
              </>,
            )
          }}
        />
      )}
      {open?.kind === 'lift' && (
        <BatchDialog
          batch={{ kind: 'rule', id: open.rule.rule_id, name: open.rule.display_name, count: open.rule.active_count }}
          heading="整批解除這個退訂欄位封鎖的人？"
          summary={
            <>
              <b>
                「{open.rule.display_name}」
                {open.rule.values === null
                  ? '有填'
                  : `是「${open.rule.values.map((v) => valueLabel(v, isBoolean(fieldOf(open.rule), open.rule.values))).join('」或「')}」`}
              </b>
              <br />
              {open.rule.removed_at && `${shortTime(open.rule.removed_at)} 移除指定`}
            </>
          }
          points={
            <>
              <li>只解除這次指定加入的。另外被封鎖的人，仍然收不到行銷訊息。</li>
              <li>之後走到的行銷訊息會照常發，之前沒發的不補送。</li>
              {fieldNotInUse(active, open.rule.field_id) ? (
                <>
                  <li>這個欄位已經不是退訂欄位，之後來源再送退訂也不會自動封鎖。</li>
                  <li>要恢復自動封鎖，請重新指定；重新指定時，符合的人會全部再封鎖。</li>
                </>
              ) : (
                <li>{FIELD_AGAIN}</li>
              )}
              <li>
                <b>解除後不能一次復原。</b>
              </li>
            </>
          }
          onClose={close}
          onDone={(count) => {
            const name = open.rule.display_name
            close(true)
            announce(
              <>
                <b>已解除 {num(count)} 筆。</b>「{name}」這一批都解除了；另外被封鎖的人仍收不到行銷訊息。
              </>,
            )
          }}
        />
      )}
    </>
  )
}
