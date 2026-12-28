import type { ReactNode } from 'react'
import type { FieldDefinition, SuppressionRule } from '../../api/types'
import { num } from '../entry-holds/model'
import { isBoolean, RuleSentence } from './ruleText'

export function RuleCard({
  rule,
  field,
  meta,
  action,
}: {
  rule: SuppressionRule
  field: FieldDefinition | undefined
  meta: string[]
  action: ReactNode
}) {
  const removed = rule.status === 'REMOVED'
  return (
    <li className={`hold${removed ? ' closed' : ''}`}>
      <div className="hold-n">
        {/* 百萬以上縮小字級，數字不會從中間斷行 */}
        <p className={`hold-big${rule.active_count >= 1_000_000 ? ' long' : ''}`}>
          <strong>{num(rule.active_count)}</strong>
          <span>人</span>
        </p>
        <p className="hold-over">{removed ? '仍在封鎖中' : rule.active_count > 0 ? '因為這個欄位封鎖中' : '目前沒有人因此封鎖'}</p>
      </div>
      <div>
        <RuleSentence name={rule.display_name} values={rule.values} boolean={isBoolean(field, rule.values)} tail={!removed} />
        <ul className="meta2">
          {meta.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </div>
      <div className="hold-act">{action}</div>
    </li>
  )
}
