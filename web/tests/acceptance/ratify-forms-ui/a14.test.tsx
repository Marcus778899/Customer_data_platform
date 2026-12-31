// @vitest-environment jsdom
/**
 * A14 匯出勾選頁：上方提示與右欄（docs/ui/ratify-v0.5.0.md 1.3）。
 * 期望值照 1.3 的句子表另寫一份（expectedTop），不從產品程式匯入。
 * 這裡列舉「畫面上走得到」的全部組合；288 種的純函式列舉由 WU/exports 的單元測試做。
 * 走不到的：欄位清單讀取中／讀不到只發生在被 400 擋之後；被 409 擋一定伴隨換版（讀到、讀取中或讀不到）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  AUD, EXPORTS, FIELDS, SEG, box, boxes, clickDialog, clickEl, clickPage, debounce, dialog, fail, h1, hold, mainEl, once,
  pageControl, problem, ready, resetAll, settle, startSend, type CWorld,
} from '../export-create-ui/fixtures'

afterEach(resetAll)

type Block = 'none' | '409' | '400' | 'other'
type Phase = 'read' | 'reading' | 'failed'
interface State {
  block: Block
  dropped: boolean
  fields: Phase
  changed: boolean
  cond: Phase
  unconfirmed: boolean
}

// ---------- 期望值（1.3 的獨立寫法） ----------
const NOT_STARTED = '還沒有開始製作。'
const RELOAD = '請重新整理再試一次。'
const FIELD1 = '「姓名」剛被改成高度敏感，不能匯出，已經幫你取消。其他勾選都還在。'
const FIELD2 = '勾選的欄位裡有不能匯出的，但現在讀不到是哪一個。'
const RIGHT = '這次沒有開始製作。先前送出的那一次還沒看到，再送一次會先查一遍。'
const LEAD = `「${SEG}」剛被林佳穎改過`
const version = (v: number) => `${LEAD}，現在是第${v}版。`

function expectedTop(s: State, v: number, requestId: string): string[] {
  const fieldsQuiet = !s.dropped && !(s.block === '400' && s.fields !== 'read')
  let first = s.dropped ? FIELD1 : s.block === '400' && s.fields === 'failed' ? FIELD2 : ''
  let second = ''
  if (s.changed || s.block === '409') {
    const still = fieldsQuiet ? '勾選都還在。' : ''
    if (s.cond === 'reading') second = `「${SEG}」剛被改過，正在讀新的條件。`
    else if (s.cond === 'failed') second = `「${SEG}」剛被改過，但現在讀不到新的條件。`
    else if (s.unconfirmed) second = `${version(v)}條件已經換成新的，請先看過。${still}`
    else if (s.block === '409') {
      second = `${version(v)}條件已經換成新的，人數跟著重算，${fieldsQuiet ? '勾選還在，' : ''}看過再按一次。`
    } else second = `${version(v)}條件已經換成新的，請先看過再匯出。${still}`
  }
  if (!s.unconfirmed && s.block !== 'none') {
    if (s.block === '409') second = NOT_STARTED + second
    else if (s.block === '400' && s.fields === 'reading') first = NOT_STARTED
    else if (first) first = NOT_STARTED + first
    else if (second) second = NOT_STARTED + second
    else first = `${NOT_STARTED}${RELOAD}請求編號：${requestId}`
  }
  return [first, second].filter(Boolean)
}

// ---------- 畫面 ----------
const tight = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, '')
const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const NOTICE = /剛被|沒有開始製作|不能匯出|不能再附上|勾選的欄位|重新整理|正在讀新的條件/
/** 重讀失敗那一塊：有「重試」、講讀不到新的條件的那個 alert */
const rereadBlock = () =>
  [...mainEl().querySelectorAll('[role="alert"]')].find(
    (a) => /讀不到新的條件/.test(a.textContent ?? '') && [...a.querySelectorAll('button')].some((b) => tight(b.textContent) === '重試'),
  )
/** 頁面上方的段落：標題之後、第一個勾選框之前，不含重讀失敗那一塊 */
function topParagraphs() {
  const first = boxes()[0]
  const block = rereadBlock()
  return [...mainEl().querySelectorAll('p')]
    .filter((p) => before(h1()!, p) && before(p, first) && !block?.contains(p))
    .map((p) => tight(p.textContent))
    .filter((t) => NOTICE.test(t))
}
/** 右欄那一塊：說明＋「再送一次」 */
const rightText = () => tight(pageControl('再送一次')?.parentElement?.textContent)
const times = (text: string, what: RegExp) => (text.match(what) ?? []).length

// ---------- 走到各種狀態 ----------
/** 只扣欄位勾選那一支（字典那一支另外帶 DISABLED） */
const holdAttributes = (w: CWorld) => hold(w, 'GET', FIELDS, (c) => !c.search.includes('DISABLED'))
const holdAudience = (w: CWorld) => hold(w, 'GET', AUD)

async function settled() {
  await settle()
  await debounce()
  await debounce()
}
/** 改勾選讓人數重算，發現版本不一樣 */
async function recount() {
  await clickEl(box('手機'))
  await settled()
}
async function bumpAndRead(w: CWorld) {
  w.bump()
  await recount()
}
function answer(w: CWorld, block: Exclude<Block, 'none'>, restrict: boolean) {
  once(w, 'POST', EXPORTS, () => {
    if (block === '409') {
      w.bump()
      return problem(409, 'AUDIENCE_CONFLICT')
    }
    if (block === 'other') return problem(422, 'SOMETHING')
    if (restrict) w.restrict('姓名')
    return problem(400, 'VALIDATION_FAILED')
  })
}
async function send(unconfirmed: boolean) {
  if (unconfirmed) {
    await clickPage('再送一次')
    await clickDialog('再送一次')
  } else await startSend()
  await settled()
}
async function retryFields() {
  const group = [...mainEl().querySelectorAll('fieldset')].find((f) => /還要附上哪些資料/.test(f.textContent ?? ''))!
  const retry = [...group.querySelectorAll('button')].find((b) => tight(b.textContent) === '重試')
  expect(retry, '欄位那一塊要有「重試」').toBeTruthy()
  await clickEl(retry!)
  await settled()
}
/** 送出不明 → 查結果還沒看到 → 取消 */
async function leaveUnconfirmed(w: CWorld) {
  once(w, 'POST', EXPORTS, fail.offline)
  await startSend()
  await clickDialog('查結果')
  await settle()
  await clickDialog('取消')
}
/** 先被 400 擋、欄位清單讀不到：之後按「重試」才會發現欄位被取消 */
async function prime(w: CWorld, unconfirmed: boolean) {
  const attrs = holdAttributes(w)
  answer(w, '400', false)
  await send(unconfirmed)
  await attrs.release(fail['500'])
  await settled()
}

/** changeFirst = 兩件事都有時，先換版、後點名 */
async function drive(s: State, changeFirst = false) {
  const w = await ready()
  if (s.unconfirmed) await leaveUnconfirmed(w)

  const byRetry = s.dropped && s.block !== '400'
  if (byRetry) await prime(w, s.unconfirmed)

  let aud: ReturnType<typeof hold> | undefined
  let attrs: ReturnType<typeof hold> | undefined
  if (s.block === '409' && s.cond !== 'read' && !s.changed) aud = holdAudience(w)
  if (s.block === '400' && (s.fields !== 'read' || (s.dropped && changeFirst))) attrs = holdAttributes(w)

  if (s.block !== 'none') {
    answer(w, s.block, s.block === '400' && s.dropped)
    await send(s.unconfirmed)
  } else if (byRetry) {
    // 打開對話框再取消：上方收掉（被 400 擋的那一次不算）
    await clickPage(s.unconfirmed ? '再送一次' : /^匯出/)
    await clickDialog('取消')
    await settled()
  }

  const change = async () => {
    if (!s.changed) {
      if (s.cond !== 'read' && s.block !== '409') {
        aud = holdAudience(w)
        await bumpAndRead(w)
      }
      return
    }
    if (s.block !== '409') await bumpAndRead(w)
    if (s.cond !== 'read') {
      aud = holdAudience(w)
      await bumpAndRead(w)
    }
  }
  const name = async () => {
    if (byRetry) {
      w.restrict('姓名')
      await retryFields()
    }
    if (attrs && s.fields === 'failed') await attrs.release(fail['500'])
    if (attrs && s.fields === 'read') await attrs.release()
    await settled()
  }
  if (changeFirst) {
    await change()
    await name()
  } else {
    await name()
    await change()
  }
  if (aud && s.cond === 'failed') await aud.release(fail['500'])
  await settled()
  return w
}

function check(w: CWorld, s: State) {
  const requestId = s.block === 'other' ? 'REQ-SOMETHING' : 'REQ-VALIDATION_FAILED'
  const v = w.seg['01JF0SEGMENT000000000000A1'].version
  expect(topParagraphs(), '頁面上方').toEqual(expectedTop(s, v, requestId))

  const all = tight(mainEl().textContent)
  expect(times(all, /剛被[^「」。]{0,20}改過/g), '「剛被改過」最多一次').toBeLessThanOrEqual(1)
  expect(times(all, /還沒有開始製作。/g), '「還沒有開始製作」的次數').toBe(!s.unconfirmed && s.block !== 'none' ? 1 : 0)
  if (s.unconfirmed) expect(all).not.toContain('重新整理')

  if (s.cond === 'failed') {
    const title = tight(rereadBlock()?.querySelector('p')?.textContent)
    const inTop = s.changed || s.block === '409'
    expect(title, '重讀失敗那一塊').toBe(inTop ? '讀不到新的條件。' : `「${SEG}」剛被改過，但現在讀不到新的條件。`)
  } else expect(rereadBlock()).toBeUndefined()

  if (s.unconfirmed && s.block !== 'none') {
    const right = rightText()
    expect(right.startsWith(RIGHT), `右欄：${right}`).toBe(true)
    expect(right).not.toContain('剛被')
    expect(right).not.toContain('不能匯出')
    const pure = !s.dropped && !s.changed && s.fields === 'read' && (s.block === 'other' || s.block === '400')
    if (pure) expect(right).toBe(`${RIGHT}請求編號：${requestId}再送一次`)
    if (s.block === '409' || s.dropped || s.fields === 'failed') expect(right).toBe(`${RIGHT}再送一次`)
  }
}

// ---------- 走得到的全部組合 ----------
const CONDS: [boolean, Phase][] = [[false, 'read'], [true, 'read'], [false, 'reading'], [false, 'failed'], [true, 'reading'], [true, 'failed']]
function reachable(): State[] {
  const out: State[] = []
  for (const unconfirmed of [false, true]) {
    for (const block of ['none', '409', '400', 'other'] as const) {
      const fields: [boolean, Phase][] = [[false, 'read'], [true, 'read']]
      if (block === '400') fields.push([false, 'reading'], [false, 'failed'])
      for (const [dropped, phase] of fields) {
        for (const [changed, cond] of CONDS) {
          if (block === '409' && !changed && cond === 'read') continue
          out.push({ block, dropped, fields: phase, changed, cond, unconfirmed })
        }
      }
    }
  }
  return out
}
const WORD = { read: '讀到', reading: '讀取中', failed: '讀不到' } as const
const label = (s: State) =>
  [
    s.unconfirmed ? '有未確認' : '沒有未確認',
    s.block === 'none' ? '沒被擋' : `被 ${s.block} 擋`,
    s.dropped ? '欄位被取消' : `欄位${WORD[s.fields]}`,
    s.changed ? '換版過' : '沒換版',
    `新條件${WORD[s.cond]}`,
  ].join('、')

describe('A14 每一種組合：上方、重讀失敗那一塊、右欄', () => {
  it('列舉到的組合數', () => {
    expect(reachable()).toHaveLength(116)
  })
  it.each(reachable().map((s) => [label(s), s] as const))('%s', async (_name, s) => {
    const w = await drive(s)
    check(w, s)
  })
})

describe('A14 先後順序相反，畫面相同', () => {
  const both = reachable().filter((s) => s.dropped && s.changed && s.block !== '409')
  it.each(both.map((s) => [label(s), s] as const))('先換版、後點名：%s', async (_name, s) => {
    const w = await drive(s, true)
    check(w, s)
  })
})

describe('A14 右欄打開的對話框、收掉、只留最新', () => {
  it.each(['409', '400', 'other'] as const)('有未確認、被 %s 擋：右欄打開的對話框是同一句', async (block) => {
    const w = await ready()
    await leaveUnconfirmed(w)
    answer(w, block, false)
    await send(true)
    await clickPage('再送一次')
    const said = tight(dialog()!.querySelector('[role="alert"]')?.textContent)
    expect(said.startsWith(RIGHT), `對話框：${said}`).toBe(true)
    expect(tight(dialog()!.textContent)).not.toContain('剛被')
    expect(topParagraphs(), '打開對話框時上方收掉').toEqual([])
    await clickDialog('取消')
    await settle()
    expect(topParagraphs()).toEqual([])
    expect(rightText().startsWith(RIGHT), '右欄留著').toBe(true)
  })

  it('打開對話框收掉上方之後，新條件讀不到：重讀失敗那一塊自己說「剛被改過」，整頁一次', async () => {
    const w = await ready()
    await leaveUnconfirmed(w)
    answer(w, '409', false)
    await send(true)
    await clickPage('再送一次')
    await clickDialog('取消')
    const aud = holdAudience(w)
    await bumpAndRead(w)
    await aud.release(fail['500'])
    await settled()
    const all = tight(mainEl().textContent)
    expect(times(all, /剛被改過，但現在讀不到新的條件/g)).toBe(1)
    expect(rightText()).not.toContain('剛被')
  })

  it('連換兩版：只寫最後的版號', async () => {
    const w = await ready()
    await bumpAndRead(w)
    await bumpAndRead(w)
    expect(topParagraphs()).toEqual([`${version(5)}條件已經換成新的，請先看過再匯出。勾選都還在。`])
  })

  it('409 之後又換版：仍照 409 的句子，版號換新的', async () => {
    const w = await ready()
    answer(w, '409', false)
    await send(false)
    await bumpAndRead(w)
    expect(topParagraphs()).toEqual([`${NOT_STARTED}${version(5)}條件已經換成新的，人數跟著重算，勾選還在，看過再按一次。`])
  })
})
