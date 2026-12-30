// 審核頁的下一步（docs/ui/review-diff.md 2.2、3.2 新增節點、3.3）。純函式；傳入的節點要先過 cleanNode
import type { JourneyNode } from '../../api/types'
import { displayName, outputSpecs, portName, targetOfPort, type OutputSpec } from '../../canvas/model'

/** 一格：說明文字＋（另一個）＋「節點名稱」 */
export interface ExitCell {
  say?: string
  another?: boolean
  name?: string
}
export interface ExitRow {
  id: string
  name: string
  port: string
  before: ExitCell
  after: ExitCell
}
export interface NextStep {
  port: string
  name: string
}

const NEW_PORT = '這次才有'
const FOLLOWS = '沒有另外接，跟「送出後」一樣，走'

export const nameOfNode = (n: JourneyNode) => displayName(n).trim()
const labelOf = (n: JourneyNode, s: OutputSpec) => (n.type === 'SplitTestNode' ? s.label : portName(s))
const namesById = (nodes: readonly JourneyNode[]) => new Map(nodes.map((n) => [n.id, nameOfNode(n)]))

/** 實際會走到的節點：接的那一個；沒接就是同一版「送出後」接的那一個 */
const goesTo = (n: JourneyNode, port: string) => targetOfPort(n, port) || targetOfPort(n, 'sent')

function cell(n: JourneyNode, port: string, names: ReadonlyMap<string, string>): ExitCell {
  const direct = targetOfPort(n, port)
  const name = names.get(direct || (port === 'skipped' ? goesTo(n, port) : ''))
  if (name === undefined) return { say: '—' }
  return direct ? { name } : { say: FOLLOWS, name }
}

export function exitRows(base: readonly JourneyNode[], draft: readonly JourneyNode[]): ExitRow[] {
  const old = new Map(base.map((n) => [n.id, n]))
  const [oldNames, newNames] = [namesById(base), namesById(draft)]
  return draft.flatMap((n) => {
    const was = old.get(n.id)
    if (!was || n.type === 'StartNode') return []
    const had = new Set(outputSpecs(was).map((s) => s.port))
    return outputSpecs(n).flatMap((s) => {
      const existed = had.has(s.port)
      const a = existed ? targetOfPort(was, s.port) : ''
      const b = targetOfPort(n, s.port)
      if (a === b) return []
      const before: ExitCell = existed ? cell(was, s.port, oldNames) : { say: NEW_PORT }
      const after = cell(n, s.port, newNames)
      if (existed && before.name !== undefined && before.name === after.name)
        after.another = goesTo(was, s.port) !== goesTo(n, s.port)
      return [{ id: `${n.id}|${s.port}`, name: nameOfNode(n), port: labelOf(n, s), before, after }]
    })
  })
}

const NO_NEXT = new Set(['StartNode', 'EndNode', 'GoalNode', 'ExitNode'])
/** 這次新增（或第一次送審）的節點接到哪裡，照畫布出口順序 */
export function nextSteps(n: JourneyNode, draft: readonly JourneyNode[]): NextStep[] {
  if (NO_NEXT.has(n.type)) return []
  const names = namesById(draft)
  return outputSpecs(n).flatMap((s) => {
    const name = names.get(targetOfPort(n, s.port))
    return name === undefined ? [] : [{ port: labelOf(n, s), name }]
  })
}
