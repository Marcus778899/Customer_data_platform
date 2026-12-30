// 審核頁「這次改了什麼」：總覽、上下的句子、三張表、進階資訊。只負責畫，內容由 buildChanges 給
import type { ReactNode, Ref } from 'react'
import { LucideIcon } from '../../components/LucideIcon'
import type { ExitCell, NextStep } from './diffExits'
import type { Line, Seg, SettingRow } from './diffSettings'
import { CHANGE_LABEL, type Cell, type Change, type Changes } from './model'
import { ReadingSkeleton } from './ReadingSkeleton'

// ---------- 一格裡的字：加粗與不拆開的包法（review-diff.md 3.6、第 6 節），字一個都不變 ----------
type Range = [from: number, to: number, className: 'rv-keep' | 'nw']

/** 「」裡 10 個字以內的名稱、「用 X 判斷」、替代字 */
const KEEP = [
  /用(?:「[^「」]*」|（[^（）]*）)判斷/g,
  /「[^「」]{1,10}」/g,
  /（(?:還沒啟用的(?:事件|欄位)(?: \d+)?|名稱讀不到的(?:受眾|事件|欄位)|只能用 API 設定的欄位)）/g,
]
const NUMBER_UNIT = /(?:第 )?\d[\d,]* (?:天|小時|分鐘|秒|版|組|次|人)/g
const PUNCTUATION = /[，、：；。・）]/

function rangesOf(segs: readonly Seg[], text: string): Range[] {
  const out: Range[] = []
  const add = (from: number, to: number, className: Range[2]) => {
    // 緊接的標點一起包，才不會跑到行首
    const end = className === 'rv-keep' && PUNCTUATION.test(text.charAt(to)) ? to + 1 : to
    if (!out.some(([a, b]) => from < b && end > a)) out.push([from, end, className])
  }
  let at = 0
  for (const s of segs) {
    if (s.keep) add(at, at + s.text.length, 'rv-keep')
    at += s.text.length + s.sep.length
  }
  for (const re of KEEP) for (const m of text.matchAll(re)) add(m.index, m.index + m[0].length, 'rv-keep')
  for (const m of text.matchAll(NUMBER_UNIT)) add(m.index, m.index + m[0].length, 'nw')
  return out.sort((a, b) => a[0] - b[0])
}

function Rich({ segs, bold = [] }: { segs: readonly Seg[]; bold?: readonly boolean[] }) {
  const text = segs.map((s) => s.text + s.sep).join('')
  const marked: boolean[] = segs.flatMap((s, i) => [
    ...Array<boolean>(s.text.length).fill(!!bold[i]),
    ...Array<boolean>(s.sep.length).fill(false),
  ])
  const piece = (from: number, to: number) => {
    const out: ReactNode[] = []
    let start = from
    for (let i = from + 1; i <= to; i++) {
      if (i < to && marked[i] === marked[start]) continue
      const chunk = text.slice(start, i)
      out.push(marked[start] ? <b key={start}>{chunk}</b> : chunk)
      start = i
    }
    return out
  }
  const nodes: ReactNode[] = []
  let at = 0
  for (const [from, to, className] of rangesOf(segs, text)) {
    nodes.push(
      ...piece(at, from),
      <span key={`s${from}`} className={className}>
        {piece(from, to)}
      </span>,
    )
    at = to
  }
  nodes.push(...piece(at, text.length))
  return <>{nodes}</>
}

const plain = (text: string) => <Rich segs={[{ text, sep: '' }]} />

// ---------- 格子 ----------
function Next({ steps }: { steps: NextStep[] }) {
  if (!steps.length) return null
  if (steps.length === 1)
    return (
      <p className="rv-next">
        <span className="rv-k">下一步：</span>
        {plain(`「${steps[0].name}」`)}
      </p>
    )
  return (
    <div className="rv-next">
      <p className="rv-k">下一步</p>
      <ul>
        {steps.map((s, i) => (
          <li key={i}>{plain(`${s.port}：「${s.name}」`)}</li>
        ))}
      </ul>
    </div>
  )
}

const nodeCell = (c: Cell | null, next: NextStep[] = []) =>
  c ? (
    <>
      <Rich segs={c.segs} bold={c.bold} />
      <Next steps={next} />
    </>
  ) : (
    '—'
  )

const exitCell = ({ say, another, name }: ExitCell) => (
  <>
    {say && <span className="rv-say">{say}</span>}
    {another && '另一個'}
    {name !== undefined && plain(`「${name}」`)}
  </>
)

function settingCell(row: SettingRow, lines: Line[], first: boolean) {
  // 描述是使用者自己寫的，原樣放
  if (row.key === 'description') return lines[0].segs[0].text
  const list = row.key === 'global_exit' && (lines.length > 1 || (!first && lines[0].segs[0].text.includes('：')))
  if (!list) return <Rich segs={lines[0].segs} bold={lines[0].bold} />
  return (
    <ul className="rv-lines">
      {lines.map((l, i) => (
        <li key={i} className={l.remark ? 'rv-remark' : undefined}>
          <Rich segs={l.segs} bold={l.bold} />
        </li>
      ))}
    </ul>
  )
}

const AGAIN = '再次進入嗎？'
const settingLabel = (label: string) =>
  label.endsWith(AGAIN) ? (
    <>
      {label.slice(0, -AGAIN.length)}
      <span className="rv-keep">{AGAIN}</span>
    </>
  ) : (
    label
  )

// ---------- 三張表 ----------
interface Columns {
  /** 這次比的版本；null = 第一次送審，沒有「之前」欄 */
  base: number | null
  next: number
}

const Heads = ({ first, base, next }: Columns & { first: ReactNode }) => (
  <thead>
    <tr>
      {first}
      {base !== null && <th scope="col">v{base}</th>}
      <th scope="col">v{next}（這次送審）</th>
    </tr>
  </thead>
)

function SettingTable({ rows, base, next }: Columns & { rows: SettingRow[] }) {
  return (
    <div className="scroll">
      <table className="stack rv-diff rv-set">
        <caption>旅程設定</caption>
        <Heads first={<th scope="col">設定</th>} base={base} next={next} />
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.key === 'description' ? 'rv-desc' : undefined}>
              <td data-label="設定">{settingLabel(r.label)}</td>
              {base !== null && <td data-label="之前">{settingCell(r, r.before, false)}</td>}
              <td data-label="這次送審">{settingCell(r, r.after, base === null)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const changeTag = (change: Change) => <span className={`chg chg-${change}`}>{CHANGE_LABEL[change]}</span>

function NodeTable({ rows, base, next }: Columns & { rows: Changes['nodes'] }) {
  return (
    <div className="scroll">
      <table className="stack rv-diff">
        <caption>節點</caption>
        <Heads
          first={
            <>
              <th scope="col">節點</th>
              <th scope="col">變更</th>
            </>
          }
          base={base}
          next={next}
        />
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td data-label="節點">{r.name}</td>
              <td data-label="變更">{changeTag(r.change)}</td>
              <td data-label="之前">{nodeCell(r.before)}</td>
              <td data-label="這次送審">{nodeCell(r.after, r.next)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 第一次送審：每個節點都是新的，沒有「變更」「之前」 */
function FirstNodeTable({ rows, next }: { rows: Changes['nodes']; next: number }) {
  return (
    <div className="scroll">
      <table className="stack rv-diff rv-first">
        <caption>節點（{rows.length} 個）</caption>
        <Heads first={<th scope="col">節點</th>} base={null} next={next} />
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td data-label="節點">{r.name}</td>
              <td data-label="這次送審">{nodeCell(r.after, r.next)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ExitTable({ rows, base, next }: Columns & { rows: Changes['exits'] }) {
  return (
    <div className="scroll">
      <table className="stack rv-diff rv-exit">
        <caption>下一步</caption>
        <Heads
          first={
            <>
              <th scope="col">節點</th>
              <th scope="col">什麼情況</th>
            </>
          }
          base={base}
          next={next}
        />
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td data-label="節點">{r.name}</td>
              <td data-label="什麼情況">{r.port}</td>
              <td data-label="之前">{exitCell(r.before)}</td>
              <td data-label="這次送審">{exitCell(r.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------- 總覽 ----------
const count = (change: Change, text: string) => (
  <span className="rv-n">
    <span className={`chg chg-${change}`}>{text}</span>
  </span>
)

function Overview({ view, failed }: { view: Changes; failed: boolean }) {
  const nodes = (['added', 'modified', 'removed'] as const)
    .map((c) => [c, view.nodes.filter((n) => n.change === c).length] as const)
    .filter(([, n]) => n > 0)
  const cells: { label: string; className?: string; value: ReactNode }[] = [
    {
      label: '旅程設定',
      className: view.settings.length ? 'on' : undefined,
      value: view.settings.length ? count('modified', `改了 ${view.settings.length} 項`) : '沒有改',
    },
    {
      label: '節點',
      // 受眾讀不到時，節點還沒比完
      className: nodes.length ? 'on' : failed ? 'part' : undefined,
      value: nodes.length
        ? nodes.flatMap(([c, n], i) => [i > 0 && ' ', <span key={c}>{count(c, `${CHANGE_LABEL[c]} ${n} 個`)}</span>])
        : failed
          ? '名稱、設定沒有改'
          : '沒有改',
    },
    {
      label: '下一步',
      className: view.exits.length ? 'on' : undefined,
      value: view.exits.length ? count('modified', `改了 ${view.exits.length} 處`) : '沒有改',
    },
  ]
  return (
    <dl className="rv-sum">
      {cells.map((c) => (
        <div key={c.label} className={c.className}>
          <dt>{c.label}</dt>
          <dd>{c.value}</dd>
        </div>
      ))}
    </dl>
  )
}

// ---------- 進階資訊 ----------
const numbered = (list: ReadonlySet<string>) => [...list].map((code, i) => (list.size > 1 ? `${i + 1} ${code}` : code)).join('、')

function advancedLines(view: Changes, codes: Props['codes'], base: number | null, next: number): string[] {
  const out: string[] = []
  if (codes.events.size + codes.fields.size > 1) {
    if (codes.events.size) out.push(`事件代碼：${numbered(codes.events)}`)
    if (codes.fields.size) out.push(`欄位代碼：${numbered(codes.fields)}`)
  }
  if (view.paths.length)
    out.push(
      `判斷用的欄位：${view.paths.map((p) => (base === null ? p.path : `v${p.side === 'before' ? base : next} ${p.path}`)).join('、')}`,
    )
  if (view.unused.length) out.push(`設定代碼：${view.unused.join('、')}`)
  return out
}

// ---------- 整塊 ----------
interface Props {
  view: Changes | null
  /** 這次比的版本；null = 第一次送審 */
  base: number | null
  /** 核准後的版號 */
  next: number
  /** 線上現在的版本 */
  latest: number | null
  /** 有受眾讀不到 */
  failed: boolean
  reading: boolean
  codes: { events: ReadonlySet<string>; fields: ReadonlySet<string> }
  headingRef?: Ref<HTMLHeadingElement>
}

export function ChangeCard({ view, base, next, latest, failed, reading, codes, headingRef }: Props) {
  return (
    <div className="card rv-changes">
      <h2 className="sec" ref={headingRef} tabIndex={-1}>
        {base !== null ? `跟 v${base} 比，這次改了什麼` : '這次送審的內容'}
      </h2>
      {reading || !view ? (
        <ReadingSkeleton label="正在讀取變更" />
      ) : (
        <Body view={view} base={base} next={next} latest={latest} failed={failed} codes={codes} />
      )}
    </div>
  )
}

function Body({ view, base, next, latest, failed, codes }: Omit<Props, 'reading' | 'headingRef' | 'view'> & { view: Changes }) {
  const first = base === null
  const behind = latest !== null && (first || latest > base)
  const same =
    !first && !view.settings.length && !view.nodes.length && !view.exits.length && !behind && !view.moved.length && !failed && !view.unused.length
  const advanced = advancedLines(view, codes, base, next)
  return (
    <>
      {behind && (
        <div className="msg warn">
          <p>
            {first
              ? `送審之後已經上線 v${latest}。這裡沒有跟 v${latest} 比過；`
              : `送審之後又上線了 v${latest}。這裡是跟 v${base} 比，沒有跟現在線上的 v${latest} 比過；`}
            核准之後，線上的 v{latest} 會換成這次送審的內容。
          </p>
        </div>
      )}
      {same ? (
        <p>旅程設定、節點、下一步都跟 v{base} 一樣。</p>
      ) : (
        <>
          {!first && <Overview view={view} failed={failed} />}
          {!first &&
            view.moved.map((m) => (
              <p key={m.id} className="rv-moved">
                {m.indirect && '間接用到的'}受眾「<b>{m.name}</b>」從<span className="nw">第 {m.from} 版</span>換成
                <span className="nw">第 {m.to} 版</span>，會影響誰符合條件。
              </p>
            ))}
          {!first && failed && (
            <p className="rv-part">
              <LucideIcon name="triangle-alert" />
              <span>上面還沒算進讀不到的受眾，重試之後才完整。</span>
            </p>
          )}
          {view.unused.length > 0 && (
            <p className="muted">
              {first
                ? '還有系統現在不會用到的設定，不影響這個旅程怎麼走。'
                : `還有系統現在不會用到的設定跟 v${base} 不一樣，不影響這個旅程怎麼走。`}
            </p>
          )}
        </>
      )}
      {view.settings.length > 0 && <SettingTable rows={view.settings} base={base} next={next} />}
      {view.nodes.length > 0 &&
        (first ? <FirstNodeTable rows={view.nodes} next={next} /> : <NodeTable rows={view.nodes} base={base} next={next} />)}
      {!first && view.exits.length > 0 && <ExitTable rows={view.exits} base={base} next={next} />}
      {advanced.length > 0 && (
        <details className="adv">
          <summary>進階資訊</summary>
          {advanced.map((line) => (
            <p key={line} className="mono">
              {line}
            </p>
          ))}
        </details>
      )}
    </>
  )
}
