// @vitest-environment jsdom
/**
 * 總覽與上下的句子（review-diff.md 3.1、3.5、4、6；review.md 6.3 第 2、4、9 列）。
 *
 * 接點 6.6 的窮舉表（逐格 → 涵蓋的測試檔「describe」）
 * | 組合 | 要涵蓋 | 涵蓋 |
 * |---|---|---|
 * | 節點算不算修改 | 2.1 每一列，正反兩個方向 | nodes「2.1」；預設值的省略與寫出另見 ratify-journey-ui/diff-table「意思一樣」；受眾版本見 canvas-audience-ui/review-changes |
 * | 下一步算不算換 | 2.2 八列；字串與陣列、null、空字串、沒寫；舊連線 | exits「2.2」 |
 * | 下一步怎麼寫 | 3.3 四種前後 × 名稱同、不同；目標只改名稱；A/B | exits「3.3」 |
 * | 種類互換（同 ID） | 出口變多、變少、一樣多；換成開始、從開始換掉 | exits「種類互換」、nodes「種類換了」 |
 * | 總覽 | 第 4 節 32 格 | 本檔「32 格」（每格都有一條）；「節點改」另有「三種數字一起」 |
 * | ⓪ | latest 等於、大於 base；base null × latest 有、沒有 × 沒改、有改 × 讀取中、讀完 | 本檔「⓪」。latest 小於 base 依 6.3 第 9 列不會發生，不測；base null 且 latest null 沒有「讀取中出現」可言，只驗不出現 |
 * | ③ | 有、沒有 × 沒改、有改；多一鍵、少一鍵、換值、null | 本檔「③」 |
 * | 第一次送審 | 受眾讀得到、讀不到 × 不使用的設定 × ⓪ | first（8 格全列） |
 * | 版面 | 一欄；兩欄有誰會進入；兩欄只有暫停中的入口 | 本檔「版面」。寬度、左緣對齊 jsdom 量不到：css.test 驗規則，實際由瀏覽器看 |
 * | 旅程名稱、描述 | 改、只差空白、清空、新填、換行 | settings「名稱、描述」 |
 * | 再次進入 | 五種 mode 兩兩；判斷欄位；間隔；用不到的欄位；不認得；6.3 第 7 列 | settings「再次進入」（20 個有向組合） |
 * | 達標事件 | 新設、拿掉、換；期限加、拿、換；只剩 goal_id | settings「達標事件」 |
 * | 隨時退出：對調 | 2.3 五種 × 結果同、不同；又多、又少；提示出現與加粗 | global-exit「對調」。「同一個事件、結果相同」兩條就是一模一樣，對調前後無法分辨，只驗不算；「一條事件一條屬性」「不認得」兩種結果同、不同都列 |
 * | 隨時退出：其他 | 一樣的兩條少一條；on_match 各種；空、null、沒寫；不認得的條件 | global-exit「其他」 |
 * | 上一版設定的形狀 | 2.4 每一列不壞 | settings、global-exit「2.4」、nodes「上一版節點設定很怪」 |
 * | 時間 | P7D／PT168H；兩種單位以上；讀不懂的同、不同 | nodes「時間」 |
 * | 「設定有改…」兩句 | 改名 × 換版 × 500→"500"；換成同名同版本的受眾 | nodes「設定有改」（8 格＋同名受眾） |
 * | 加粗 | 3.6「怎麼對」每一列；值與名稱含「・」「，」；A/B；只換版本；6.3 第 6 列 | bold；退出條件在 global-exit |
 * | 編號 | 0、1、2 以上 × 事件、欄位 × 誰會進入、旅程設定、節點；整頁同號 | codes「編號」（代表組合，不做全乘積：號碼只看代碼數與首次出現的位置） |
 * | 進階資訊 | 3.5 四種單獨與一起；順序 | codes「進階資訊」 |
 */
import { describe, expect, it } from 'vitest'
import {
  NAME, NOTHING, PART, SEG, UNUSED, add, all, captions, card, expectNothing, firstLive, heading, heads, line, live, moved, msg, nd, open, overview,
  patch, problem, says, seg, settled, setup, show, table, texts, userEvent, waitFor, screen, within, drop, type Def, type Open, type Routes,
} from './fixtures'
import { isDisabled, mustAction } from '../journey-review-ui/fixtures'

setup()

/* ---------- 第 4 節：32 格 ---------- */
type Audience = '沒換版' | '有換版' | '有讀不到' | '有換版也有讀不到'
const AUDIENCE: Audience[] = ['沒換版', '有換版', '有讀不到', '有換版也有讀不到']
const down = () => problem(500, 'INTERNAL_ERROR')

function grid(settings: boolean, nodes: boolean, next: boolean, audience: Audience): Open {
  const base = line()
  let draft: Def = settings ? line({ description: '新的說明' }) : line()
  if (nodes && next) {
    draft = add(patch(draft, 'wait_1', { outputs: { next: 'wait_2' } }), nd('wait_2', 'WaitDelayNode', { duration: 'P1D' }, { next: 'send_1' }, '等待 2'))
  } else if (nodes) draft = patch(draft, 'wait_1', { config: { duration: 'P3D' } })
  else if (next) draft = patch(draft, 'wait_1', { outputs: { next: 'end_1' } })
  const hasMoved = audience === '有換版' || audience === '有換版也有讀不到'
  const failed = audience === '有讀不到' || audience === '有換版也有讀不到'
  const routes: Routes = {}
  if (failed) routes[`GET /api/v1/audiences/${SEG.active}`] = down
  return {
    draft, base, routes,
    pins: { [SEG.vip]: hasMoved ? 3 : 2 },
    basePins: { [SEG.vip]: 2, ...(failed ? { [SEG.active]: 1 } : {}) },
  }
}

const COMBOS = [false, true].flatMap((s) => [false, true].flatMap((n) => [false, true].map((x) => [s, n, x] as const)))
const CELLS = COMBOS.flatMap(([s, n, x]) => AUDIENCE.map((a) => [`設定${s ? '改' : '沒'}・節點${n ? '改' : '沒'}・下一步${x ? '改' : '沒'}・${a}`, s, n, x, a] as const))

describe('32 格', () => {
  it.each(CELLS)('%s', async (_t, s, n, x, a) => {
    await show(grid(s, n, x, a))
    const hasMoved = a === '有換版' || a === '有換版也有讀不到'
    const failed = a === '有讀不到' || a === '有換版也有讀不到'
    const sentences = [...(hasMoved ? [moved(NAME.vip, 2, 3)] : []), ...(failed ? [PART] : [])]
    if (!s && !n && !x && !sentences.length) return expectNothing()
    const cells = [
      s ? '改了 1 項' : '沒有改',
      n ? (x ? '新增 1 個' : '修改 1 個') : failed ? '名稱、設定沒有改' : '沒有改',
      x ? '改了 1 處' : '沒有改',
    ]
    expect(overview()).toEqual(cells)
    expect(says()).toEqual(sentences)
    expect(captions()).toEqual([...(s ? ['旅程設定'] : []), ...(n ? ['節點'] : []), ...(x ? ['下一步'] : [])])
    // 深色粗線 = 有改；琥珀色虛線 = 還沒比完
    const boxes = [...card().querySelectorAll('dl > div')]
    expect(boxes.map((b) => b.classList.contains('on'))).toEqual([s, n, x])
    expect(boxes.map((b) => b.classList.contains('part'))).toEqual([false, failed && !n, false])
    // 總覽 → 句子 → 三張表
    const dl = card().querySelector('dl')!
    const first = card().querySelector('table')
    for (const p of [...card().querySelectorAll('p')].filter((p) => sentences.includes(p.textContent ?? ''))) {
      expect(dl.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      if (first) expect(p.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('三種數字一起：各自一個色標，中間只有一個半形空格', async () => {
    const draft = add(
      patch(drop(line(), 'end_1'), 'wait_1', { config: { duration: 'P3D' } }),
      nd('n1', 'EndNode', {}, {}, '甲'), nd('n2', 'EndNode', {}, {}, '乙'),
    )
    await show({ draft, base: line() })
    expect(overview()?.[1]).toBe('新增 2 個 修改 1 個 刪除 1 個')
    const dd = card().querySelectorAll('dd')[1]
    expect([...dd.querySelectorAll('.chg')].map((c) => c.textContent)).toEqual(['新增 2 個', '修改 1 個', '刪除 1 個'])
  })

  it('① 兩個受眾換版：一個一句', async () => {
    await show({ draft: line(), base: line(), pins: { [SEG.vip]: 3, [SEG.active]: 4 }, basePins: { [SEG.vip]: 2, [SEG.active]: 1 } })
    expect(says().sort()).toEqual([moved(NAME.vip, 2, 3), moved(NAME.active, 1, 4)].sort())
  })

  it('① 這次有節點直接用到、但沒有一列寫出新舊兩版：開頭沒有「間接用到的」', async () => {
    const draft = add(line(), nd('cond_1', 'ConditionNode', { condition: all(seg(SEG.vip)) }, {}, '分流'))
    await show({ draft, base: line(), pins: { [SEG.vip]: 3 }, basePins: { [SEG.vip]: 2 } })
    expect(says()).toEqual([moved(NAME.vip, 2, 3, false)])
  })

  it('① 前後兩版同一個節點都直接用到它：表裡寫得出新舊，不另外寫', async () => {
    const d = add(line(), nd('cond_1', 'ConditionNode', { condition: all(seg(SEG.vip)) }, {}, '分流'))
    await show({ draft: d, base: d, pins: { [SEG.vip]: 3 }, basePins: { [SEG.vip]: 2 } })
    expect(says()).toEqual([])
    expect(overview()).toEqual(['沒有改', '修改 1 個', '沒有改'])
  })

  it('② 前面有警示圖示', async () => {
    await show(grid(false, false, false, '有讀不到'))
    const p = [...card().querySelectorAll('p')].find((p) => p.textContent === PART)
    expect(p, says().join('／')).toBeTruthy()
    expect(p!.querySelector('svg')).toBeTruthy()
  })
})

/* ---------- 第 1 節三個例子 ---------- */
describe('最常見的改法', () => {
  const short = () => patch(drop(line(), 'wait_1'), 'src_1', { outputs: { next: 'send_1' } })

  it('插入一個節點：新增 1 個、下一步改了 1 處', async () => {
    await show({ draft: line(), base: short() })
    expect(overview()).toEqual(['沒有改', '新增 1 個', '改了 1 處'])
    expect(texts('節點')).toEqual([['等待 1', '新增', '—', '等 2 天下一步：「提醒信」']])
    expect(texts('下一步')).toEqual([['加入購物車', '進入後', '「提醒信」', '「等待 1」']])
    expect(heads('節點')).toEqual(['節點', '變更', 'v3', 'v4（這次送審）'])
    expect(heads('下一步')).toEqual(['節點', '什麼情況', 'v3', 'v4（這次送審）'])
  })

  it('拿掉中間的節點：刪除 1 個、下一步改了 1 處；不寫它原本接到哪裡', async () => {
    await show({ draft: short(), base: line() })
    expect(overview()).toEqual(['沒有改', '刪除 1 個', '改了 1 處'])
    expect(texts('節點')).toEqual([['等待 1', '刪除', '等 2 天', '—']])
    expect(texts('下一步')).toEqual([['加入購物車', '進入後', '「等待 1」', '「提醒信」']])
  })

  it('改一個設定：修改 1 個、下一步沒有改', async () => {
    await show({ draft: patch(line(), 'wait_1', { config: { duration: 'P3D' } }), base: line() })
    expect(overview()).toEqual(['沒有改', '修改 1 個', '沒有改'])
    expect(texts('節點')).toEqual([['等待 1', '修改', '等待 1・等 2 天', '等待 1・等 3 天']])
    expect(captions()).toEqual(['節點'])
  })

  it('完全一樣：只寫一句', async () => {
    await show({ draft: line(), base: line() })
    expectNothing()
  })
})

/* ---------- ⓪ ---------- */
describe('⓪ 送審之後又上線了新版本', () => {
  const changed = () => patch(line(), 'wait_1', { config: { duration: 'P3D' } })
  const banner = (s: string) => {
    const p = [...card().querySelectorAll('p')].find((p) => p.textContent === s)!
    expect(p, says().join('／')).toBeTruthy()
    const box = heading().nextElementSibling!
    expect(box.contains(p), '要在標題正下方').toBe(true)
    expect(box.matches('.msg.warn')).toBe(true)
    expect(box.classList.contains('rv-note')).toBe(false)
    expect(box.getAttribute('role')).toBeNull()
  }

  it('沒改、線上 v4：不寫「都跟 v3 一樣」，改寫三格', async () => {
    await show({ draft: line(), base: line(), latest: 4 })
    banner(live(4))
    expect(says()).toEqual([live(4)])
    expect(overview()).toEqual(['沒有改', '沒有改', '沒有改'])
    expect(captions()).toEqual([])
  })

  it('有改、線上 v4：提示在總覽上面，欄名是比的那一版與這次的版號', async () => {
    await show({ draft: changed(), base: line(), latest: 4 })
    banner(live(4))
    expect(heading().textContent).toBe('跟 v3 比，這次改了什麼')
    expect(overview()).toEqual(['沒有改', '修改 1 個', '沒有改'])
    expect(heads('節點')).toEqual(['節點', '變更', 'v3', 'v5（這次送審）'])
  })

  it.each([false, true])('線上仍是 v3（有改 %s）：沒有提示', async (c) => {
    await show({ draft: c ? changed() : line(), base: line(), latest: 3 })
    expect(says().filter((s) => s.startsWith('送審之後'))).toEqual([])
    expect(card().querySelector('.msg')).toBeNull()
  })

  it('跟 ①②③ 同時出現：⓪ 在總覽上面，①②③ 照順序在下面', async () => {
    const o = grid(false, false, false, '有換版也有讀不到')
    await show({ ...o, latest: 4, draft: { ...(o.draft as Def), settings: { budget: 1 } } })
    expect(says()).toEqual([live(4), moved(NAME.vip, 2, 3), PART, UNUSED])
    expect(overview()).toEqual(['沒有改', '名稱、設定沒有改', '沒有改'])
  })

  it('第一次送審、線上沒有版本：沒有提示', async () => {
    await show({ draft: line(), base: null, latest: null })
    expect(says().filter((s) => s.startsWith('送審之後'))).toEqual([])
  })

  it.each([line(), changed()])('第一次送審、送審之後已經上線 v1（第二句）', async (draft) => {
    await show({ draft, base: null, latest: 1 })
    banner(firstLive(1))
    expect(overview()).toBeNull()
    expect(heads(/^節點/)).toEqual(['節點', 'v2（這次送審）'])
  })

  it('讀取中不出現，讀完跟總覽一起出現', async () => {
    let go!: () => void
    const gate = new Promise<void>((r) => { go = r })
    open({
      draft: line(), base: line(), latest: 4, basePins: { [SEG.vip]: 2 }, pins: { [SEG.vip]: 2 },
      routes: { [`GET /api/v1/audiences/${SEG.vip}`]: () => gate.then(() => problem(404, 'AUDIENCE_NOT_FOUND')) },
    })
    await waitFor(() => expect(screen.getByText('正在讀取變更')).toBeTruthy(), { timeout: 10000 })
    expect(document.body.textContent).not.toContain('送審之後')
    expect(card().querySelector('dl')).toBeNull()
    expect(card().querySelector('table')).toBeNull()
    for (const name of ['核准並發佈', '退回']) expect(isDisabled(await mustAction(name))).toBe(false)
    go()
    await settled()
    banner(live(4))
  })

  it.each([false, true])('讀取失敗：骨架收掉，一定看得到；重試後焦點回到這一塊的標題（兩欄、沒有誰會進入 %s）', async (has_entry_hold) => {
    await show({ ...grid(false, false, false, '有讀不到'), latest: 4, detail: { has_entry_hold } })
    banner(live(4))
    const retry = screen.getByRole('button', { name: /重試/ })
    await userEvent.click(retry)
    expect(document.activeElement).toBe(heading())
  })

  it.each([null, 'REJECTED'])('沒有待審核的送審（review_status %s）：不出現', async (review_status) => {
    open({ draft: line(), base: line(), latest: 4, detail: { review_status, has_draft: false }, routes: {} })
    await screen.findByText(/這個旅程目前沒有待審核的送審/, {}, { timeout: 10000 })
    expect(document.body.textContent).not.toContain('送審之後')
  })
})

/* ---------- ③ 不使用的設定 ---------- */
describe('③ 系統現在不會用到的設定', () => {
  const CASES: [string, unknown, unknown, boolean][] = [
    ['多一個鍵', {}, { budget: 100 }, true],
    ['少一個鍵', { priority: 1 }, {}, true],
    ['換值', { priority: 1 }, { priority: 2 }, true],
    ['巢狀值換了', { on_pause: { keep: true } }, { on_pause: { keep: false } }, true],
    ['值是 null ＝ 沒寫', {}, { budget: null }, false],
    ['物件裡的 null ＝ 沒寫', { on_pause: {} }, { on_pause: { keep: null } }, false],
    ['兩版一樣', { priority: 1 }, { priority: 1 }, false],
  ]
  it.each(CASES)('%s × 沒改', async (_t, a, b, say) => {
    await show({ draft: line({ settings: b }), base: line({ settings: a }) })
    if (!say) return expectNothing()
    expect(says()).toEqual([UNUSED])
    expect(overview()).toEqual(['沒有改', '沒有改', '沒有改'])
    expect(captions()).toEqual([])
  })

  it.each(CASES)('%s × 有改：不算進「改了 N 項」', async (_t, a, b, say) => {
    await show({ draft: line({ settings: b, description: '新' }), base: line({ settings: a }) })
    expect(overview()).toEqual(['改了 1 項', '沒有改', '沒有改'])
    expect(says()).toEqual(say ? [UNUSED] : [])
    expect(texts('旅程設定').map((r) => r[0])).toEqual(['描述'])
  })

  it('內層的舊鍵不說', async () => {
    const settings = (v: number) => ({ reentry: { mode: 'ONCE', old: v }, goal: { goal_id: `g${v}`, extra: v }, global_exit: { conditions: [], legacy: v } })
    await show({ draft: line({ settings: settings(2) }), base: line({ settings: settings(1) }) })
    expectNothing()
  })
})

/* ---------- 版面 ---------- */
describe('版面', () => {
  const changed = () => patch(line(), 'send_1', { config: msg({ channel_id: 'b' }) })
  const below = () => {
    const columns = document.querySelector('.au-ed')!
    expect(columns).toBeTruthy()
    expect(columns.contains(card())).toBe(false)
    expect(columns.nextElementSibling).toBe(card())
  }

  it('沒有誰會進入、沒有暫停中的入口：一欄，這一塊在最下面', async () => {
    await show({ draft: changed(), base: line() })
    expect(document.querySelector('.au-ed')).toBeNull()
    expect(card().nextElementSibling?.matches('.card')).not.toBe(true)
    expect(table('節點')).toBeTruthy()
  })

  it('兩欄有誰會進入：移到兩欄下面', async () => {
    const audienceEntry = (d: Def) => add(patch(d, 'start', { outputs: { next: ['src_1', 'aud_1'] } }),
      nd('aud_1', 'AudienceSourceNode', { segment_id: SEG.value }, { next: 'wait_1' }, '受眾入口'))
    await show({ draft: audienceEntry(changed()), base: audienceEntry(line()), pins: { [SEG.value]: 3 }, basePins: { [SEG.value]: 3 } })
    expect(screen.getByRole('heading', { name: '誰會進入' })).toBeTruthy()
    below()
    expect(within(card()).queryByRole('heading', { name: '誰會進入' })).toBeNull()
  })

  it('兩欄但只有暫停中的入口（沒有誰會進入）：一樣移到兩欄下面', async () => {
    await show({ draft: changed(), base: line(), detail: { has_entry_hold: true } })
    expect(screen.queryByRole('heading', { name: '誰會進入' })).toBeNull()
    below()
  })
})

/* ---------- 三張表一起 ---------- */
describe('讀屏', () => {
  it('總覽是 dl；表的欄名 scope="col"', async () => {
    await show(grid(true, true, true, '沒換版'))
    expect(card().querySelector('dl')).toBeTruthy()
    const ths = [...card().querySelectorAll('th')]
    expect(ths.length).toBe(3 + 4 + 4)
    for (const th of ths) expect(th.getAttribute('scope')).toBe('col')
    expect(heads('旅程設定')).toEqual(['設定', 'v3', 'v4（這次送審）'])
    expect(document.body.textContent).not.toContain(NOTHING)
  })
})
