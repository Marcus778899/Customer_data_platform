// 唯讀旅程圖：@xyflow/react 負責節點與連線繪製，座標來自 model.ts（layout 或 dagre 由左到右）。
// 縮放用 CSS scale（初始縮放規則見 card.ts），超出容器時容器自己左右捲動；縮放列與「右邊還有 N 個節點」提示在圖下方同一排。
import {
  BaseEdge,
  getSmoothStepPath,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon as ZoomIcon } from '../components/CanvasIcons'
import { LucideIcon } from '../components/LucideIcon'
import { Icon } from '../pages/trace/Icons'
import { CARD_W, pickZoom } from './card'
import { type FlowNodeData, type GraphModel } from './model'
import { dedupeLabels, loopDash, loopLabel, routeEdge, routeKind, type LoopLabel, type Route } from './route'
import { VariantRows } from './VariantRows'

const STATE_TEXT = { visited: '已經過', current: '目前位置', cancelled: '已取消', unsent: '未發送', stopped: '已中止', failed: '發生問題', unvisited: '未經過', plain: '' } as const
/** 狀態字前置圖示（與軌跡頁時間軸同一套） */
const STATE_ICON = { visited: 'check', current: 'dot', cancelled: 'ban', stopped: 'stop', failed: 'alert' } as const

type StepViewData = FlowNodeData & { selected: boolean; onToggle: () => void }
type StepNode = Node<StepViewData, 'step'>

export const fmtCount = (n: number) => n.toLocaleString('en-US')

/** 軌跡的次數說明：目前位置「第 N 次」、已經過多次「第 N 次經過」 */
function visitText(d: FlowNodeData): string | null {
  if (d.state === 'current' && d.visit) return `第 ${d.visit} 次`
  if (d.state === 'visited' && d.passes) return `第 ${d.passes} 次經過`
  if (d.state === 'cancelled' || d.state === 'unsent') return d.cancelNote ?? null
  return null
}

const StepNodeView = memo(function StepNodeView({ data }: NodeProps<StepNode>) {
  const visit = visitText(data)
  const rows = data.rows
  const categoryText = rows ? `${data.categoryLabel}・${rows.length} 組` : data.categoryLabel
  const label = [
    data.name,
    `${data.categoryLabel}節點`,
    data.typeText ?? data.type,
    STATE_TEXT[data.state],
    visit,
    ...(rows ?? []).map((r) => `${r.label} ${r.weight}%`),
    data.stat ? `人數 ${fmtCount(data.stat.entered)}，目前 ${fmtCount(data.stat.current)}` : null,
  ]
    .filter(Boolean)
    .join('，')
  return (
    <button
      type="button"
      className={`node${rows ? ' many' : ''} cat-${data.category} ${data.state === 'plain' ? '' : data.state}${data.selected ? ' selected' : ''}`}
      aria-pressed={data.selected}
      aria-label={label}
      onClick={data.onToggle}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span className="n-head">
        <span className={`n-cat${data.txn ? ' txn' : ''}`}>{categoryText}</span>
        {data.state !== 'plain' && data.state !== 'unvisited' && (
          <span className="n-state">
            {data.state === 'unsent' ? (
              <LucideIcon name="bell-off" />
            ) : (
              <Icon name={STATE_ICON[data.state]} size={16} strokeWidth={data.state === 'visited' || data.state === 'current' ? 3 : 2.5} />
            )}
            {STATE_TEXT[data.state]}
          </span>
        )}
        {data.state === 'unvisited' && <span className="sr">未經過</span>}
      </span>
      <span className="n-name" title={data.name}>{data.name}</span>
      {rows && <VariantRows rows={rows} />}
      {data.stat ? (
        <span className="n-stat">
          <span>
            <b>{fmtCount(data.stat.entered)}</b> 人數
          </span>{' '}
          <span>
            <b>{fmtCount(data.stat.current)}</b> 目前
          </span>
        </span>
      ) : rows ? (
        // 多組卡片沒有類型行（出口 y 要對齊各列）；只有軌跡的次數說明另寫一行
        visit && <span className="n-type">{visit}</span>
      ) : (
        <span className="n-type">{visit ?? (data.typeText === data.name ? '' : (data.typeText ?? data.type))}</span>
      )}
      {rows ? (
        rows.map((r) => <Handle key={r.port} id={r.port} type="source" position={Position.Right} style={{ top: r.y }} isConnectable={false} />)
      ) : (
        <Handle type="source" position={Position.Right} isConnectable={false} />
      )}
    </button>
  )
})

interface FlowEdgeData extends Record<string, unknown> {
  taken: boolean
  skipped: boolean
  back: boolean
  /**
   * 連線起訖（流程座標），由卡片位置算出。不用 React Flow 給的 sourceX／Y：它量接點時不知道外層的 CSS 縮放，
   * 縮放不是 100% 時線頭會偏掉（高卡片下面幾列差到幾十 px）
   */
  from: { x: number; y: number }
  to: { x: number; y: number }
  /** 目標不在右邊時的折線；往右是 null */
  route: Route | null
  /** 「再等一輪」；不寫是 null */
  label: LoopLabel | null
  /** 從多組卡片的某一列出發 */
  row: boolean
  path: string
  /** 這條點狀線經過別條線的字：要挖空的位置；沒有是 null */
  cut: Cut | null
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}
interface Cut {
  id: string
  /** 遮罩要蓋住整條線 */
  area: Box
  holes: Box[]
  /** 箭頭佔的那一塊不挖 */
  keep: Box
}

/** 「再等一輪」後面的底 */
const labelBox = (l: LoopLabel): Box => ({ x: l.x - (l.anchor === 'end' ? 66 : 34), y: l.y - 15, width: 68, height: 18 })

/** 點狀線在別條線的字的位置要挖空（只有 M、L、Q 指令，轉角當直線看） */
function cutFor(id: string, path: string, others: Box[]): Cut | null {
  const n = (path.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
  const xs = n.filter((_, i) => i % 2 === 0)
  const ys = n.filter((_, i) => i % 2 === 1)
  const holes = others.filter((b) =>
    xs.some(
      (x, i) =>
        i > 0 &&
        Math.min(x, xs[i - 1]) < b.x + b.width &&
        Math.max(x, xs[i - 1]) > b.x &&
        Math.min(ys[i], ys[i - 1]) < b.y + b.height &&
        Math.max(ys[i], ys[i - 1]) > b.y,
    ),
  )
  if (!holes.length) return null
  const [left, top] = [Math.min(...xs) - 20, Math.min(...ys) - 20]
  // 箭頭 10×10、尖端超出終點 2px（marker 的 refX 是 8）：中心在終點往回 3px，方向看最後一段
  const pts = xs.map((x, i) => ({ x, y: ys[i] }))
  const end = pts[pts.length - 1]
  const prev = pts.filter((p) => p.x !== end.x || p.y !== end.y).at(-1) ?? end
  return {
    id,
    area: { x: left, y: top, width: Math.max(...xs) + 20 - left, height: Math.max(...ys) + 20 - top },
    holes,
    keep: { x: end.x - 3 * Math.sign(end.x - prev.x) - 5, y: end.y - 3 * Math.sign(end.y - prev.y) - 5, width: 10, height: 10 },
  }
}

function FlowEdgeView(props: EdgeProps<Edge<FlowEdgeData>>) {
  const { id, data } = props
  const { route, label, path, cut } = data!
  const cls = ['e', data?.taken && 'taken', data?.skipped && !data.taken && 'skipped', data?.back && 'back']
    .filter(Boolean)
    .join(' ')
  const markerId = `mk-${id}`
  return (
    <g aria-hidden="true">
      <defs>
        <marker
          id={markerId}
          className={data?.taken ? 'mk taken' : 'mk'}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="10"
          markerHeight="10"
          markerUnits="userSpaceOnUse"
          orient="auto"
        >
          <path d="M0 0L10 5L0 10z" />
        </marker>
      </defs>
      {cut && (
        <mask id={cut.id} maskUnits="userSpaceOnUse" {...cut.area}>
          <rect {...cut.area} fill="white" />
          {cut.holes.map((h) => (
            <rect key={`${h.x},${h.y}`} {...h} fill="black" />
          ))}
          <rect {...cut.keep} fill="white" />
        </mask>
      )}
      <g mask={cut ? `url(#${cut.id})` : undefined}>
        <BaseEdge id={id} path={path} className={cls} style={data!.back ? loopDash(route) : undefined} markerEnd={`url(#${markerId})`} />
      </g>
      {label && (
        <>
          {/* 字後面的底：蓋住點狀線，線在字的兩側斷開 */}
          <rect className="e-bg" {...labelBox(label)} />
          <text className="e-label" x={label.x} y={label.y} textAnchor={label.anchor}>
            再等一輪
          </text>
        </>
      )}
    </g>
  )
}

const noop = () => undefined

/** 量不到容器寬度時（測試環境、尚未排版）的可用寬度：1440 寬扣掉側欄與邊距 */
const FALLBACK_WIDTH = 1160
/** 手動縮放範圍與每按一下的步進 */
const ZOOM_LOW = 0.25
const ZOOM_HIGH = 1.5
const ZOOM_STEP = 0.1
/** 縮到這個比例以下，百分比轉警告色（文字偏小） */
const READABLE = 0.7
/** 捲到底的容許誤差（px） */
const END_SLACK = 2

const clampZoom = (z: number) => Math.min(ZOOM_HIGH, Math.max(ZOOM_LOW, Math.round(z * 100) / 100))

/** 容器的可視寬度與目前水平捲動位置（容器改變、捲動時更新） */
function useScrollBox(ref: React.RefObject<HTMLElement | null>): { width: number; left: number } {
  const [box, setBox] = useState({ width: 0, left: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setBox((b) => (b.width === el.clientWidth && b.left === el.scrollLeft ? b : { width: el.clientWidth, left: el.scrollLeft }))
    read()
    el.addEventListener('scroll', read)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    ro?.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      ro?.disconnect()
    }
  }, [ref])
  return { width: box.width || FALLBACK_WIDTH, left: box.left }
}

/** 空白處按住左右拖曳（滑鼠；觸控本來就能捲） */
function useDragScroll(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let startX = 0
    let startLeft = 0
    let active = false
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || (e.target as Element).closest('button')) return
      active = true
      startX = e.clientX
      startLeft = el.scrollLeft
    }
    const move = (e: PointerEvent) => {
      if (active) el.scrollLeft = startLeft - (e.clientX - startX)
    }
    const up = () => {
      active = false
    }
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [ref])
}

const nodeTypes = { step: StepNodeView }
const edgeTypes = { flow: FlowEdgeView }

export function FlowGraph({
  model,
  label,
  selectedId = null,
  onSelect,
}: {
  model: GraphModel
  label: string
  selectedId?: string | null
  onSelect?: (id: string | null) => void
}) {
  const cardH = model.cardH
  // 同一頁有兩張圖時，遮罩 id 不相撞
  const uid = useId().replace(/[^\w-]/g, '')
  const nodes = useMemo<StepNode[]>(
    () =>
      model.nodes.map((n) => ({
        id: n.id,
        type: 'step',
        position: { x: n.x, y: n.y },
        data: { ...n.data, selected: n.id === selectedId, onToggle: () => onSelect?.(n.id === selectedId ? null : n.id) },
        width: CARD_W,
        height: n.h,
        draggable: false,
        selectable: false,
        focusable: false,
        // 先給接點位置，連線不必等瀏覽器量測就能畫出來
        handles: [
          { type: 'target', position: Position.Left, x: 0, y: n.h / 2, width: 1, height: 1 },
          ...(n.data.rows ?? [{ port: null, y: n.h / 2 }]).map((r) => ({
            id: r.port,
            type: 'source' as const,
            position: Position.Right,
            x: CARD_W,
            y: r.y,
            width: 1,
            height: 1,
          })),
        ],
      })),
    [model, selectedId, onSelect],
  )
  const edges = useMemo<Edge<FlowEdgeData>[]>(() => {
    const byId = new Map(model.nodes.map((n) => [n.id, n]))
    const cards = model.nodes.map((n) => ({ x: n.x, y: n.y, h: n.h }))
    const drawn = model.edges.map((e) => {
      const source = byId.get(e.source)!
      const target = byId.get(e.target)!
      const row = source.data.rows?.find((r) => r.port === e.port)
      // 左右各讓 1px，箭頭尖端才不會整個壓到卡片底下
      const from = { x: source.x + CARD_W + 1, y: source.y + (row?.y ?? source.h / 2) }
      const to = { x: target.x - 1, y: target.y + target.h / 2 }
      const route = routeKind(source, target) === 'forward' ? null : routeEdge(from, source, target, cards, e.lane)
      return { e, source, row, from, to, route }
    })
    // 重疊時字給走過的那條（它最後畫，藍色實際路線不被灰線蓋住）
    const byTaken = drawn.map((_, i) => i).sort((a, b) => Number(drawn[b].e.taken) - Number(drawn[a].e.taken))
    const kept = dedupeLabels(byTaken.map((i) => (drawn[i].e.back ? loopLabel(drawn[i].route, drawn[i].source) : null)))
    const labels = new Map(byTaken.map((i, k) => [i, kept[k]]))
    // 欄距只有 32px：列出口的線用預設外伸 20px 會打圈疊在一起
    const paths = drawn.map(
      ({ row, from, to, route }) =>
        route?.d ??
        getSmoothStepPath({
          sourceX: from.x,
          sourceY: from.y,
          targetX: to.x,
          targetY: to.y,
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          borderRadius: 8,
          offset: row ? 8 : 20,
        })[0],
    )
    const boxes = drawn.map((_, i) => {
      const l = labels.get(i)
      return l ? labelBox(l) : null
    })
    const cuts = drawn.map(({ e }, i) =>
      e.back ? cutFor(`cut-${uid}-${i}`, paths[i], boxes.filter((b, j): b is Box => j !== i && b !== null)) : null,
    )
    const all = drawn.map(({ e, row, from, to, route }, i) => ({
      id: e.id,
      source: e.source,
      sourceHandle: row ? e.port : undefined,
      target: e.target,
      type: 'flow',
      selectable: false,
      focusable: false,
      data: { taken: e.taken, skipped: e.skipped, back: e.back, from, to, route, label: labels.get(i) ?? null, row: !!row, path: paths[i], cut: cuts[i] },
    }))
    // 有字的線最後畫：重疊的點狀線才不會蓋回字上
    return all.sort((a, b) => Number(!!a.data.label) - Number(!!b.data.label))
  }, [model, uid])
  const wrap = useRef<HTMLDivElement>(null)
  const { width: cw, left } = useScrollBox(wrap)
  useDragScroll(wrap)

  const auto = useMemo(() => pickZoom(cw - 2, model.width, (z) => cw / z, model.nodes.map((n) => n.x)), [cw, model])
  // 手動縮放只在同一張圖、同一個容器寬度內有效；換圖或容器改變就回到自動值
  const [manual, setManual] = useState<{ model: GraphModel; cw: number; z: number } | null>(null)
  const scale = manual && manual.model === model && manual.cw === cw ? manual.z : auto

  // 換圖或初始縮放改變：捲回最左；圖比框高時（手機）再捲到主幹列（開始節點那一列置中）
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    el.scrollLeft = 0
    const start = model.nodes.reduce<(typeof model.nodes)[number] | null>((a, n) => (a === null || n.x < a.x ? n : a), null)
    if (start && el.scrollHeight > el.clientHeight) el.scrollTop = Math.max(0, (start.y + cardH / 2) * auto - el.clientHeight / 2)
  }, [model, auto, cardH])

  const contentW = model.width * scale
  const atEnd = contentW <= cw + 0.5 || left + cw >= contentW - END_SLACK
  const total = model.nodes.length
  const hidden = useMemo(() => {
    const right = (left + cw) / scale
    return model.nodes.filter((n) => n.x + CARD_W > right + 0.5).length
  }, [model, left, cw, scale])

  const setZoom = (z: number) => setManual({ model, cw, z: clampZoom(z) })
  const fitAll = () => {
    setZoom(Math.floor(((cw - 2) / model.width) * 100) / 100)
    window.requestAnimationFrame(() => {
      if (wrap.current) wrap.current.scrollLeft = 0
    })
  }
  const low = scale < READABLE - 0.0005

  return (
    <div className="graphwrap">
      <div className="graphbox">
        <div className="graph" role="group" aria-label={label} tabIndex={0} ref={wrap}>
          <div style={{ width: model.width * scale, height: model.height * scale }}>
            <div
              className="inner"
              style={{ width: model.width, height: model.height, transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: '0 0' }}
            >
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                defaultViewport={{ x: 0, y: 0, zoom: 1 }}
                minZoom={1}
                maxZoom={1}
                nodesDraggable={false}
                nodesConnectable={false}
                nodesFocusable={false}
                edgesFocusable={false}
                elementsSelectable={false}
                panOnDrag={false}
                panOnScroll={false}
                zoomOnScroll={false}
                zoomOnPinch={false}
                zoomOnDoubleClick={false}
                preventScrolling={false}
                // 有 click 處理才會讓節點接收指標事件（節點卡本身用 button 處理點擊）
                onNodeClick={noop}
                disableKeyboardA11y
              />
            </div>
          </div>
        </div>
        <div className="cvfade" hidden={atEnd} aria-hidden="true" />
      </div>
      <div className="zrow">
        <div className="zbar" role="group" aria-label="縮放">
          <button type="button" className="btn secondary sm" aria-label="縮小" onClick={() => setZoom(scale - ZOOM_STEP)}>
            <ZoomIcon name="minus" size={16} />
          </button>
          <span className={`pct${low ? ' low' : ''}`}>{Math.round(scale * 100)}%</span>
          <button type="button" className="btn secondary sm" aria-label="放大" onClick={() => setZoom(scale + ZOOM_STEP)}>
            <ZoomIcon name="plus" size={16} />
          </button>
          <button type="button" className="btn secondary sm" aria-label="看全圖" title="看全圖：整張圖縮進畫面" onClick={fitAll}>
            <ZoomIcon name="maximize" size={16} />
          </button>
        </div>
        <p className="zhint-ro muted" role="status" aria-live="off">
          {atEnd ? `已看到全部 ${total} 個節點` : `右邊還有 ${Math.max(1, hidden)} 個節點，左右滑動或按「看全圖」`}
        </p>
      </div>
    </div>
  )
}

