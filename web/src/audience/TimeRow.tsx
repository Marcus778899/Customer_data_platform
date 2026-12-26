// 期間：最近、指定日期區間、從以前到現在、從客戶的某個日期算起
import { useState } from 'react'
import { Choices } from './Choices'
import { useEditor } from './context'
import { dateToIso, type BehaviorDraft, type TimeDraft } from './draft'
import { DIRECTIONS, PERIODS } from './operators'
import { Part } from './Part'
import { PeriodInput } from './PeriodInput'
import { fieldOptions } from './fieldOptions'
import { rangeText } from './say'
import { addDays, toLocal } from './zone'

export function TimeControls({ draft, invalid }: { draft: BehaviorDraft; invalid: boolean }) {
  const { dict, patch, isAdmin } = useEditor()
  const time = draft.time
  const set = (p: Partial<TimeDraft>) => patch(draft.key, { time: { ...time, ...p } })
  const range = dict.zone ? rangeText(time.from, time.to, dict.zone) : { from: '', to: '' }
  // 帶時間的欄位輸入到 00:00 時不能變回日期欄：型別一旦是日期時間就維持
  const [timed, setTimed] = useState({ from: false, to: false })
  const from = range.from.includes('T')
  const to = range.to.includes('T')
  if ((from && !timed.from) || (to && !timed.to)) setTimed({ from: timed.from || from, to: timed.to || to })
  const shown = (key: 'from' | 'to') => (timed[key] && dict.zone ? toLocal(time[key], dict.zone) : range[key])
  const anchors = (dict.fields ?? []).filter(
    (f) => f.scope === 'PROFILE' && (f.data_type === 'DATE' || f.data_type === 'DATETIME'),
  )
  const bound = (label: '從' | '到', key: 'from' | 'to') => (
    <input
      type={timed[key] ? 'datetime-local' : 'date'}
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={shown(key)}
      disabled={!dict.zone}
      onChange={(e) => {
        const v = e.target.value
        if (label === '從') set({ from: dateToIso(v, dict.zone) })
        // 結束日含當天：送隔天 00:00
        else set({ to: dateToIso(v && !v.includes('T') ? addDays(v, 1) : v, dict.zone) })
      }}
    />
  )
  return (
    <>
      <Part label="期間" before="在">
        <Choices label="期間" value={time.kind} options={PERIODS} onChange={(kind) => set({ kind: kind as TimeDraft['kind'] })} />
        {time.kind === 'RELATIVE' && (
          <>
            <PeriodInput period={time} invalid={invalid} onChange={set} />
            <span className="cs-w">內</span>
          </>
        )}
      </Part>
      {time.kind === 'ABSOLUTE' && (
        <>
          <Part label="從">{bound('從', 'from')}</Part>
          <Part label="到" before="到">
            {bound('到', 'to')}
            <span className="cs-w">為止</span>
          </Part>
        </>
      )}
      {time.kind === 'PROFILE' && (
        <>
          <Part label="哪個日期">
            <Choices
              label="哪個日期"
              value={time.anchor}
              placeholder="選一個"
              options={fieldOptions(anchors, time.anchor, isAdmin)}
              onChange={(anchor) => set({ anchor })}
            />
          </Part>
          <Part label="方向">
            <Choices label="方向" value={time.direction} options={DIRECTIONS} onChange={(d) => set({ direction: d as TimeDraft['direction'] })} />
            <PeriodInput period={time} invalid={invalid} onChange={set} />
            <span className="cs-w">內</span>
          </Part>
        </>
      )}
    </>
  )
}
