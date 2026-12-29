// 審核頁的某一塊還在讀：先畫骨架，不寫字
export function ReadingSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr">{label}</span>
      <span className="skel" style={{ width: '70%' }} />
      <span className="skel" />
    </div>
  )
}
