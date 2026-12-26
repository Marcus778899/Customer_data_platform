/** 5 組以上 A/B 分流卡片的組名列（編輯畫布與唯讀圖共用）；第 i 列的中線就是第 i 個出口（card.ts outletY） */
export function VariantRows({ rows }: { rows: readonly { port: string; label: string; weight: number }[] }) {
  return (
    <span className="n-vars">
      {rows.map((r) => (
        <span className="n-var" key={r.port}>
          <span title={r.label}>{r.label}</span>
          <span>{r.weight ?? 0}%</span>
        </span>
      ))}
    </span>
  )
}
