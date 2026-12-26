/** 「1 個受眾、2 個旅程」各段；沒有用到 = 空陣列 */
export function usedParts(u: { audiences: number; journeys: number }): string[] {
  const parts: string[] = []
  if (u.audiences) parts.push(`${u.audiences} 個受眾`)
  if (u.journeys) parts.push(`${u.journeys} 個旅程`)
  return parts
}
