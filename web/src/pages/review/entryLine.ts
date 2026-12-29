// 發佈前人數的句子（docs/ui/ratify-v0.5.0.md A9）
/** 有沒有客戶在等待放行；面板裡的預覽一律當沒有 */
export type Hold = 'yes' | 'no' | 'unknown'

export function entryLine({ count, cancelled, hold, name }: { count: number; cancelled: boolean; hold: Hold; name: string }) {
  if (count === 0)
    return { title: `目前沒有人在${name === '受眾' ? '這個受眾' : name}裡`, text: '之後符合條件的人都會進入。' }
  if (hold !== 'no' && !cancelled)
    return {
      title: `已經在${name}裡，不會因為這次發佈進入`,
      text: '其中如果有正在等待放行的人，他們仍然由管理員決定。發佈之後才符合條件的人，才會開始走。',
    }
  return { title: `已經在${name}裡，不會進入`, text: '發佈之後才符合條件的人，才會開始走。' }
}

/** 人數算不出來時，已經在受眾裡的人會怎樣 */
export const uncountedLine = (action: '發佈' | '核准', where: string, hold: Hold) =>
  `${action}時已經在${where}裡的人，${hold === 'no' ? '一樣不會進入' : '不會因為這次發佈進入'}。`
