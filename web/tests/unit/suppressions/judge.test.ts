/** judge()：仲裁「所有組合」每列至少一例 */
import { describe, expect, it } from 'vitest'
import type { SuppressionImport } from '../../../src/api/types'
import { judge, type Sent } from '../../../src/pages/suppressions/useUpload'

const ME = 'U1'
/** key = 內容；added 決定人數是否相同 */
const sent = (key: string, added = 2): Sent => ({
  body: { type: 'EMAIL', values: Array.from({ length: added }, (_, i) => `${key}${i}@x.tw`), file_name: 'f.csv' },
  preview: { total: added, added, duplicated: 0, invalid: 0 } as Sent['preview'],
})
const batch = (added = 2, user = ME) =>
  ({ type: 'EMAIL', total: added, added, duplicated: 0, invalid: 0, file_name: 'f.csv', note: null, created_by: { user_id: user } }) as SuppressionImport
const note = (s: Sent, text: string): Sent => ({ ...s, body: { ...s.body, note: text } })

const A = sent('a')
const B = sent('b')
const C = sent('c')
const three = sent('d', 3)

describe('judge', () => {
  it.each([
    ['紀錄裡沒有', [A], A, [], null, 0],
    ['別人上傳的不算', [A], A, [batch(2, 'U2')], null, 0],
    ['1 份就是那一份', [A], A, [batch()], 'added', 1],
    ['1 份但最後填的沒送過', [A], B, [batch()], 'earlier', 1],
    ['只改了說明', [A], note(A, '改'), [batch()], 'earlier', 1],
    ['人數不同、配得上最後填的（第一份）', [A, three], A, [batch()], 'added', 1],
    ['人數不同、配得上最後填的（最後一份）', [A, three], three, [batch(3)], 'added', 1],
    ['人數不同、配得上別份', [A, three], three, [batch()], 'earlier', 1],
    ['多批含它', [A, three], A, [batch(), batch(3)], 'added', 2],
    ['多批不含它', [A, three], B, [batch(), batch(3)], 'earlier', 2],
    ['數字相同、最後填第一份、1 批', [A, B], A, [batch()], 'unclear', 1],
    ['數字相同、最後填最後一份、1 批', [A, B], B, [batch()], 'unclear', 1],
    ['兩份都寫入', [A, B], B, [batch(), batch()], 'added', 2],
    ['最後填的沒送過、多批', [A, B], C, [batch(), batch()], 'earlier', 2],
    ['同一份送兩次、1 批', [A, A], A, [batch()], 'added', 1],
    ['同一份送兩次、2 批', [A, A], A, [batch(), batch()], 'added', 2],
    ['A→B→A 共兩批', [A, B, A], A, [batch(), batch()], 'added', 2],
    ['三份數字相同、只有兩批', [A, B, C], A, [batch(), batch()], 'unclear', 2],
    ['三份數字相同、三批', [A, B, C], A, [batch(), batch(), batch()], 'added', 3],
  ] as [string, Sent[], Sent, SuppressionImport[], string | null, number][])('%s', (_n, list, current, batches, verdict, count) => {
    const found = judge(batches, list, current.body, ME)
    expect(found?.verdict ?? null).toBe(verdict)
    expect(found?.count ?? 0).toBe(count)
  })
})
