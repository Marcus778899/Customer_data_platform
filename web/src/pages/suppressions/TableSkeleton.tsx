export function TableSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr">載入中</span>
      <table className="stack sup-list" aria-hidden="true">
        <tbody>
          {[0, 1, 2].map((i) => (
            <tr key={i}>
              <td>
                <span className="skel" />
              </td>
              <td>
                <span className="skel" />
              </td>
              <td>
                <span className="skel" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
