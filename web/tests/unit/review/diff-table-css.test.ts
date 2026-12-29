// 審核頁差異表的欄寬（jsdom 量不到版面，只檢查樣式有寫、而且只管這張表）
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(__dirname, '../../../src/styles/app.css'), 'utf8')
const page = readFileSync(resolve(__dirname, '../../../src/pages/review/ReviewPage.tsx'), 'utf8')
const block = /@media \(min-width: 641px\) \{\s*(table\.rv-diff[\s\S]*?)\r?\n\}/.exec(css)?.[1] ?? ''

describe('差異表欄寬', () => {
  it('節點欄、變更欄有寬度，其餘兩欄不指定（平分）', () => {
    expect(block).toContain('table-layout: fixed')
    expect(block).toMatch(/th:first-child \{ width: [\d.]+em; \}/)
    expect(block).toMatch(/th:nth-child\(2\) \{ width: [\d.]+em; \}/)
    expect(block).not.toMatch(/nth-child\([34]\)/)
  })
  it('變更欄不換行，節點名照常換行、不省略', () => {
    expect(block).toMatch(/td:nth-child\(2\) \{ white-space: nowrap; \}/)
    expect(block).not.toContain('text-overflow')
    expect(block).not.toContain('td:first-child')
  })
  it('規則都限定在這張表，窄螢幕不套用', () => {
    for (const line of block.split(/\r?\n/).filter((l) => l.includes('{'))) {
      for (const selector of line.split('{')[0].split(',')) expect(selector.trim()).toMatch(/^table\.rv-diff\b/)
    }
    expect(page).toContain('className="stack rv-diff"')
  })
})
