// 面板標頭的按鈕
/** 面板標頭右側：「› 收合」＋「× 關閉」（收合鈕在 ≤1100px 由 CSS 隱藏，面板排到圖下方時不需要） */
export function PanelActions({ onCollapse, onClose }: { onCollapse?: () => void; onClose: () => void }) {
  return (
    <div className="ph-act">
      {onCollapse && (
        <button type="button" className="btn secondary sm panel-collapse" onClick={onCollapse}>
          <span aria-hidden="true">›</span> 收合
        </button>
      )}
      <button type="button" className="btn secondary sm" onClick={onClose}>
        <span aria-hidden="true">×</span> 關閉
      </button>
    </div>
  )
}
