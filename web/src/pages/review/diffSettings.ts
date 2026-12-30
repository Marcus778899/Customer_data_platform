// 審核頁的比對：相同判斷、不同的那一段加粗、旅程設定（docs/ui/review-diff.md 2.3、2.4、3.4、3.6）。純函式
import type { DraftDefinition, JourneyNode } from '../../api/types'
import type { Names } from '../../canvas/dictionary'
import { opNoValue, opValueText } from '../../canvas/eventFilter'
import { entryEventNames } from '../../canvas/model'
import { durationKey, durationWords } from './duration'
import { API_ONLY_FIELD, quoted } from './readState'

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown): Record<string, unknown> => (isObj(v) ? v : {})
const text = (v: unknown) => (typeof v === 'string' ? v : '')

/** 鍵的順序不影響的字串 */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`
  return JSON.stringify(v) ?? 'null'
}

/** 每一層的 null 都等於省略；分組的 is_control 省略等於 false */
export function withoutBlanks(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutBlanks)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(
    Object.entries(v)
      .filter(([key, x]) => x !== null && x !== undefined && !(key === 'is_control' && x === false))
      .map(([key, x]) => [key, withoutBlanks(x)]),
  )
}

/** 上一版可能是 API 直接建立的：寫字之前先整理成畫面讀得動的形狀（比對仍用原值） */
export function cleanNode(n: JourneyNode): JourneyNode {
  const config = { ...obj(n.config) }
  if ('variants' in config)
    config.variants = (Array.isArray(config.variants) ? config.variants : [])
      .filter(isObj)
      .map((v) => ({ ...v, label: text(v.label) }))
  return { ...n, name: typeof n.name === 'string' ? n.name : null, config, outputs: obj(n.outputs) as JourneyNode['outputs'] }
}
export const nodesOf = (nodes: unknown): JourneyNode[] => (Array.isArray(nodes) ? (nodes.filter(isObj) as unknown as JourneyNode[]) : [])

// ---------- 寫不出來的值（review-diff.md 2.4）：只管怎麼寫；比對與先後一律用原本的值 ----------
const filled = (v: unknown): v is string => typeof v === 'string' && v !== ''
const scalar = (v: unknown) => filled(v) || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))

/** 屬性條件寫得出來嗎；寫不出來的整個寫（畫面無法編輯的條件） */
export const readableLeaf = (l: object): l is { field: string; operator: string; value?: unknown } => {
  const { field, operator, value } = l as Record<string, unknown>
  if (!filled(field) || !filled(operator)) return false
  return opNoValue(operator) || scalar(value) || (Array.isArray(value) && value.length > 0 && value.every(scalar))
}

/** 寫字用的節點：名稱、時間、受眾的形狀不對就當成沒填（出口與比對仍用原本的節點） */
export function readableNode(n: JourneyNode): JourneyNode {
  const config = { ...obj(n.config) }
  for (const k of ['event_name', 'segment_id', 'timeout', 'debounce']) if (!filled(config[k])) delete config[k]
  if (isObj(config.profile_filter)) config.profile_filter = { ...config.profile_filter, segment_id: text(config.profile_filter.segment_id) }
  return { ...n, config }
}

/** A/B 一組的比例；不是數字就明講 */
export const shareText = (weight: unknown) => (Number.isFinite(weight) ? `${weight}%` : null)
export const NO_SHARE = '（比例讀不出來）'

// ---------- 段與加粗 ----------
export interface Seg {
  text: string
  /** 段後面的標點，不加粗 */
  sep: string
  /** 整段是一個不拆開的單位 */
  keep?: boolean
  /** 比對用的字；省略就是 text */
  key?: string
  /** 節點名稱：只跟名稱比 */
  isName?: boolean
  /** 不參與比對、不加粗的句子 */
  plain?: boolean
}
export const joinSegs = (segs: readonly Seg[]) => segs.map((s) => s.text + s.sep).join('')

/** 兩格各自哪幾段加粗（3.6「怎麼對」） */
export function markBold(before: readonly Seg[], after: readonly Seg[]): [boolean[], boolean[]] {
  const key = (s: Seg) => s.key ?? s.text
  const names = (list: readonly Seg[]) => list.filter((s) => s.isName).map(key)
  const rest = (list: readonly Seg[]) => list.filter((s) => !s.isName && !s.plain).map(key)
  const renamed = stable(names(before)) !== stable(names(after))
  const [a, b] = [rest(before), rest(after)]
  const unmatched = (mine: string[], theirs: string[]) => {
    const left = [...theirs]
    return mine.map((k) => {
      const i = left.indexOf(k)
      if (i < 0) return true
      left.splice(i, 1)
      return false
    })
  }
  let [ua, ub] = [unmatched(a, b), unmatched(b, a)]
  // 每一段都配得到、只是先後不同
  if (stable(a) !== stable(b) && !ua.includes(true) && !ub.includes(true)) [ua, ub] = [a.map(() => true), b.map(() => true)]
  const spread = (list: readonly Seg[], marks: boolean[]) => {
    let i = 0
    return list.map((s) => (s.isName ? renamed : s.plain ? false : marks[i++]))
  }
  return [spread(before, ua), spread(after, ub)]
}

// ---------- 旅程設定 ----------
export type Side = 'before' | 'after'
export interface Line {
  segs: Seg[]
  bold: boolean[]
  /** 不是條件的說明行 */
  remark?: boolean
  /** 這一行是一條退出條件 */
  condition?: boolean
}
export interface SettingRow {
  key: 'name' | 'reentry' | 'goal' | 'global_exit' | 'description'
  label: string
  before: Line[]
  after: Line[]
}
/** 只有 API 做得到的判斷欄位路徑，放進階資訊 */
export interface ApiPath {
  side: Side
  path: string
}

export const LOOKS_SAME = '；設定有改，但寫出來跟上一版一樣'
export const ORDER_MATTERS = '順序有影響：同時符合時，照前面那一條算。'
const NONE = '沒有設定'

const line = (...segs: Seg[]): Line => ({ segs, bold: segs.map(() => false) })
const whole = (t: string) => line({ text: t, sep: '' })
const sentence = (parts: { text: string; keep?: boolean }[]): Seg[] => parts.map((p, i) => ({ ...p, sep: i < parts.length - 1 ? '，' : '' }))

interface Reentry {
  mode: 'UNLIMITED' | 'ONCE' | 'DEDUP_KEY' | 'COOLDOWN' | 'DEDUP_KEY_WITH_COOLDOWN'
  path: string | null
  cooldown: string | null
}
const MODE_TEXT: Record<Reentry['mode'], string> = {
  UNLIMITED: '不限制',
  ONCE: '每位客戶只進入一次',
  DEDUP_KEY: '同一筆購物車只進入一次',
  COOLDOWN: '隔一段時間才可再進入',
  DEDUP_KEY_WITH_COOLDOWN: '同一筆只進入一次，且要隔一段時間',
}
export function reentryOf(settings: unknown): Reentry {
  const r = obj(obj(settings).reentry)
  const mode = typeof r.mode === 'string' && Object.hasOwn(MODE_TEXT, r.mode) ? (r.mode as Reentry['mode']) : 'UNLIMITED'
  const usesKey = mode === 'DEDUP_KEY' || mode === 'DEDUP_KEY_WITH_COOLDOWN'
  const usesCooldown = mode === 'COOLDOWN' || mode === 'DEDUP_KEY_WITH_COOLDOWN'
  if (usesKey && typeof r.dedup_key_path !== 'string') return { mode: 'UNLIMITED', path: null, cooldown: null }
  return {
    mode,
    path: usesKey ? (r.dedup_key_path as string) : null,
    cooldown: usesCooldown && typeof r.cooldown === 'string' && r.cooldown ? r.cooldown : null,
  }
}

interface Goal {
  event: string
  window: string | null
}
export function goalOf(settings: unknown): Goal | null {
  const g = obj(obj(settings).goal)
  const c = obj(g.condition)
  if (c.type !== 'event' || !text(c.event)) return null
  return { event: c.event as string, window: text(g.window) || null }
}

export interface Exit {
  kind: 'event' | 'attribute' | 'unknown'
  condition: Record<string, unknown>
  goal: boolean
  /** 條件與結果：相同的才配得成一對 */
  key: string
}
export function exitsOf(settings: unknown): Exit[] {
  const group = obj(obj(settings).global_exit)
  const list = Array.isArray(group.conditions) ? group.conditions.filter(isObj) : []
  return list.map((c) => {
    // 跟引擎一樣：自己有寫就看自己的，沒寫才用整組的；不認得的是退出
    const goal = (c.on_match ?? group.on_match) === 'GOAL_MET'
    const condition = Object.fromEntries(Object.entries(obj(withoutBlanks(c))).filter(([k]) => k !== 'on_match'))
    const kind =
      condition.type === 'event' && typeof condition.event === 'string'
        ? 'event'
        : condition.type === 'attribute' && typeof condition.field === 'string' && typeof condition.operator === 'string'
          ? 'attribute'
          : 'unknown'
    return { kind, condition, goal, key: `${goal}${stable({ since: 'ENROLLMENT', ...condition })}` }
  })
}

/** 這兩條對調會不會改變結果（2.3 的表） */
function orderCounts(a: Exit, b: Exit): boolean {
  if (a.goal === b.goal) return false
  if (a.kind === 'event' && b.kind === 'event') return a.condition.event === b.condition.event
  return a.kind === 'attribute' && b.kind === 'attribute'
}

export function matchExits(before: readonly Exit[], after: readonly Exit[]) {
  const taken = new Set<number>()
  const pairs: [number, number][] = []
  before.forEach((a, i) => {
    const j = after.findIndex((b, k) => !taken.has(k) && b.key === a.key)
    if (j < 0) return
    taken.add(j)
    pairs.push([i, j])
  })
  const matched = new Set(pairs.map(([i]) => i))
  const extraBefore = before.map((_, i) => !matched.has(i))
  const extraAfter = after.map((_, j) => !taken.has(j))
  const reordered = pairs.some(([i, j], p) => pairs.slice(p + 1).some(([i2, j2]) => j2 < j && orderCounts(before[i], before[i2])))
  return { extraBefore, extraAfter, reordered, changed: reordered || extraBefore.includes(true) || extraAfter.includes(true) }
}

const RESERVED = new Set(['reentry', 'goal', 'global_exit'])
/** 系統不使用的設定鍵：有上一版列不同的，第一次送審列值不是 null 的 */
export function unusedKeys(base: unknown, draft: unknown, first: boolean): string[] {
  const [a, b] = [obj(base), obj(draft)]
  const value = (o: Record<string, unknown>, k: string) => (Object.hasOwn(o, k) ? stable(withoutBlanks(o[k] ?? null)) : 'null')
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => !RESERVED.has(k) && (first ? value(b, k) !== 'null' : value(a, k) !== value(b, k)))
    .sort()
}

type Def = Pick<DraftDefinition, 'name' | 'description' | 'settings' | 'nodes'>

/** 旅程設定表的列；沒改的列不寫，也就不會查名稱。base 是 null 代表第一次送審 */
export function settingRows(base: Def | null, draft: Def, names: Names) {
  const rows: SettingRow[] = []
  const paths: ApiPath[] = []
  const first = base === null
  const entry = (def: Def) => entryEventNames({ nodes: nodesOf(def.nodes).map(cleanNode) })
  const sides = (base ? [['before', base], ['after', draft]] : [['after', draft]]) as [Side, Def][]

  /** 兩格各寫一次；整句一樣就在後面接一句，不同的段加粗 */
  const add = (key: SettingRow['key'], label: string, write: (def: Def, side: Side) => Seg[]) => {
    const [a, b] = sides.length === 2 ? sides.map(([side, def]) => write(def, side)) : [[], write(draft, 'after')]
    const same = !first && joinSegs(a) === joinSegs(b)
    if (same) b.push({ text: LOOKS_SAME, sep: '', plain: true })
    const [boldA, boldB] = first ? [[], b.map(() => false)] : markBold(a, b)
    rows.push({ key, label, before: first ? [] : [{ segs: a, bold: boldA }], after: [{ segs: b, bold: boldB }] })
  }

  if (base && text(base.name).trim() !== text(draft.name).trim()) {
    const written = (def: Def) => whole(`「${text(def.name).trim()}」`)
    rows.push({ key: 'name', label: '旅程名稱', before: [written(base)], after: [written(draft)] })
  }

  const reentryKey = (def: Def) => {
    const r = reentryOf(def.settings)
    return stable([r.mode, r.path, durationKey(r.cooldown)])
  }
  if (!base || reentryKey(base) !== reentryKey(draft))
    add('reentry', '同一位客戶可以再次進入嗎？', (def, side) => {
      const r = reentryOf(def.settings)
      const parts: { text: string; keep?: boolean }[] = [{ text: MODE_TEXT[r.mode] }]
      if (r.path !== null) {
        const key = /^\$\.trigger\.properties\.([^.[\]]+)$/.exec(r.path)?.[1]
        if (key === undefined && r.path !== '') paths.push({ side, path: r.path })
        const field = key === undefined ? API_ONLY_FIELD : quoted(names.condField(`trigger.properties.${key}`, entry(def)))
        parts.push({ text: `用${field}判斷`, keep: true })
      }
      if (r.cooldown !== null) parts.push({ text: `上一次旅程結束後隔 ${durationWords(r.cooldown)}` })
      return sentence(parts)
    })

  const goalKey = (def: Def) => {
    const g = goalOf(def.settings)
    return stable(g && [g.event, durationKey(g.window)])
  }
  if (!base || goalKey(base) !== goalKey(draft))
    add('goal', '達標事件', (def) => {
      const g = goalOf(def.settings)
      if (!g) return sentence([{ text: NONE }])
      return sentence([{ text: quoted(names.event(g.event)) }, ...(g.window ? [{ text: `進入旅程後 ${durationWords(g.window)}內才算` }] : [])])
    })

  const [was, now] = [base ? exitsOf(base.settings) : [], exitsOf(draft.settings)]
  const match = matchExits(was, now)
  if (!base || match.changed) {
    const written = (list: Exit[], def: Def) => {
      const events = entry(def)
      return list.map((e) => {
        const c = e.condition
        const what =
          e.kind === 'event' && c.event !== ''
            ? `做了${quoted(names.event(c.event as string))}`
            : e.kind === 'attribute' && readableLeaf(c)
              ? `${quoted(names.condField(c.field, events))}${opValueText(c.operator, c.value)}`
              : '（畫面無法編輯的條件）'
        return `${what}：${e.goal ? '視為達標' : '退出'}`
      })
    }
    const a = base ? written(was, base) : []
    const b = written(now, draft)
    const emptied = !first && (!a.length || !b.length)
    const cell = (list: string[], extra: boolean[]): Line[] =>
      (list.length ? list : [NONE]).map((t, i) => ({
        segs: [{ text: t, sep: '' }],
        bold: [!first && (emptied || extra[i])],
        condition: list.length > 0,
      }))
    const after = cell(b, match.extraAfter)
    // 寫出來一樣、意思不同：第 k 條對第 k 條
    const left = a.filter((_, i) => match.extraBefore[i])
    b.forEach((t, j) => {
      const at = match.extraAfter[j] ? left.indexOf(t) : -1
      if (at < 0) return
      left.splice(at, 1)
      after[j].segs.push({ text: LOOKS_SAME, sep: '', plain: true })
      after[j].bold.push(false)
    })
    if (match.reordered && !first) after.push({ segs: [{ text: ORDER_MATTERS, sep: '' }], bold: [true], remark: true })
    rows.push({ key: 'global_exit', label: '隨時退出', before: first ? [] : cell(a, match.extraBefore), after })
  }

  const description = (def: Def) => text(def.description).trim()
  if (base ? description(base) !== description(draft) : description(draft)) {
    const written = (def: Def) => whole(description(def) || '沒有填')
    rows.push({ key: 'description', label: '描述', before: base ? [written(base)] : [], after: [written(draft)] })
  }
  return { rows, paths }
}
