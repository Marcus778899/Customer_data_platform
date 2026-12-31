// 換事件時哪些條件還適用：事件篩選、條件節點、退出屬性共用同一套判斷。
import type { FieldDefinition, DataType } from '../api/types'
import { TRIGGER_PREFIX, type lookups } from './dictionary'
import { inferType } from './leaf'
import { displayName, entryEventNames, isGroup, type Cond, type Def } from './model'

/** 新事件的屬性容不容得下原本的內容：使用中、同型別、固定選項裡有原值 */
export function fits(values: readonly string[], type: DataType, after: FieldDefinition | undefined) {
  if (!after || after.status !== 'ACTIVE' || after.data_type !== type) return false
  return after.data_type !== 'ENUM' || values.every((v) => after.allowed_values.includes(v))
}

interface Leaf {
  type?: string
  field?: string
  operator?: string
  value?: unknown
}

/** 換事件清掉了哪些：各條件節點幾項、旅程設定的退出條件幾項 */
export interface Cleared {
  nodes: { id: string; name: string; count: number }[]
  exit: number
}

/** 進入事件從 before 換成 after 之後，引用觸發事件屬性的條件節點與退出屬性，不適用的清成還沒填 */
export function retargetTrigger(before: Def, after: Def, condField: ReturnType<typeof lookups>['condField']): { def: Def; cleared: Cleared } {
  let count = 0
  const oldEntry = entryEventNames(before)
  const newEntry = entryEventNames(after)
  const leaf = <T extends Leaf>(l: T): T => {
    const ref = l.field ?? ''
    if (l.type !== 'attribute' || !ref.startsWith(TRIGGER_PREFIX)) return l
    const was = condField(ref, oldEntry)
    const now = condField(ref, newEntry)
    if (was?.field_id === now?.field_id) return l
    // 沒有值、比較又不分型別的列沒有東西可清
    if (l.value === undefined && ['', 'IS_NULL', 'IS_NOT_NULL'].includes(l.operator ?? '')) return l
    const values = l.value === undefined ? [] : [l.value].flat().map(String)
    if (fits(values, was?.data_type ?? inferType(l.value), now)) return l
    const rest = { ...l, operator: '' }
    delete rest.value
    count++
    return rest
  }
  const cond = (c: Cond): Cond => (isGroup(c) ? { ...c, children: c.children.map(cond) } : (leaf(c as Leaf) as Cond))

  const cleared: Cleared = { nodes: [], exit: 0 }
  const nodes = after.nodes.map((n) => {
    if (n.type !== 'ConditionNode' || !n.config.condition) return n
    count = 0
    const condition = cond(n.config.condition as Cond)
    if (count) cleared.nodes.push({ id: n.id, name: displayName(n), count })
    return { ...n, config: { ...n.config, condition } }
  })
  count = 0
  const exit = after.settings.global_exit as { conditions?: Leaf[] } | undefined
  const settings = exit?.conditions ? { ...after.settings, global_exit: { ...exit, conditions: exit.conditions.map(leaf) } } : after.settings
  cleared.exit = count
  return { def: { ...after, nodes, settings }, cleared }
}
