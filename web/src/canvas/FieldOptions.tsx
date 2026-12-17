// 欄位下拉的選項（條件節點與事件篩選共用）：分組＋「白話名（代碼）」，最後一項手動輸入（規格 backlog-ui「欄位下拉」）。

export interface FieldChoice {
  /** 選項的 value（完整欄位路徑） */
  value: string
  /** 顯示用代碼（不含前綴的鍵） */
  code: string
  /** 白話名；沒有對照時等於代碼 */
  label: string
}
export interface FieldGroup {
  label: string
  choices: FieldChoice[]
}

export const CUSTOM_FIELD = '__custom__'

/** 選項文字：有白話名顯示「白話名（代碼）」，沒有的只顯示代碼 */
export const choiceText = (c: Pick<FieldChoice, 'code' | 'label'>) => (c.label !== c.code ? `${c.label}（${c.code}）` : c.code)

/** 組內順序：有白話名的在前（保留原順序），其餘照字母序 */
export function sortChoices(list: FieldChoice[]): FieldChoice[] {
  const named = list.filter((c) => c.label !== c.code)
  const plain = list.filter((c) => c.label === c.code).sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  return [...named, ...plain]
}

/** extra：目前已選、但不在建議清單的欄位，放在分組之前，文字同樣是「白話名（代碼）」 */
export function FieldOptions({ groups, extra }: { groups: FieldGroup[]; extra?: FieldChoice | null }) {
  return (
    <>
      <option value="">（選擇欄位）</option>
      {extra && <option value={extra.value}>{choiceText(extra)}</option>}
      {groups
        .filter((g) => g.choices.length > 0)
        .map((g) => (
          <optgroup key={g.label} label={g.label}>
            {sortChoices(g.choices).map((c) => (
              <option key={c.value} value={c.value}>
                {choiceText(c)}
              </option>
            ))}
          </optgroup>
        ))}
      <option value={CUSTOM_FIELD}>手動輸入欄位代碼…</option>
    </>
  )
}
