// 「客戶做過的事」：事件、算什麼、比較、期間、只算某些事件
import { LucideIcon } from '../components/LucideIcon'
import { Choices } from './Choices'
import { useEditor } from './context'
import { emptyAttribute, emptyGroup, type BehaviorDraft } from './draft'
import { EventFilter } from './EventFilter'
import { AGO_COMPARE, FUNCTIONS, MEASURES, NUMBER_COMPARE } from './operators'
import { Part } from './Part'
import { PeriodInput, UnitNote } from './PeriodInput'
import { eventName, fieldName } from './say'
import { TimeControls } from './TimeRow'
import { ZoneNote } from './ZoneNote'

export function BehaviorBody({ draft }: { draft: BehaviorDraft }) {
  const { dict, names, patch, problems, asked } = useEditor()
  const change = (p: Parameters<typeof patch>[1]) => patch(draft.key, p)
  const invalid = problems.get(draft.key)?.kind === 'bad' || (asked && problems.has(draft.key))
  const m = draft.measure
  const last = m === 'LAST_OCCURRED' || m === 'FIRST_OCCURRED'
  const counted = m === 'COUNT' || m === 'AGGREGATE' || m === 'DISTINCT'
  const events = (dict.events ?? []).filter((e) => e.status === 'ACTIVE' || e.event_name === draft.event)
  const eventOptions = events.map((e) => ({ value: e.event_name, label: `${eventName(e)}${e.status === 'DISABLED' ? '（已停用）' : ''}` }))
  if (draft.event && !events.some((e) => e.event_name === draft.event)) eventOptions.push({ value: draft.event, label: '原本選的事件' })
  const properties = (dict.fields ?? []).filter(
    (f) =>
      f.scope === 'EVENT' &&
      f.event_name === draft.event &&
      (f.status === 'ACTIVE' || f.ref === draft.aggField) &&
      (m === 'DISTINCT' || f.data_type === 'NUMBER'),
  )
  const valueLabel = m === 'COUNT' ? '次數' : m === 'DISTINCT' ? '種數' : '數值'
  const input = (label: string, key: 'text' | 'max') => (
    <input
      type="text"
      className="n"
      inputMode="decimal"
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={draft[key]}
      placeholder="數字"
      onChange={(e) => change({ [key]: e.target.value })}
    />
  )
  return (
    <>
      <div className="cs">
        <Part label="事件">
          <Choices
            label="事件"
            value={draft.event}
            placeholder={dict.events ? '選一個事件' : '載入中…'}
            disabled={!dict.events}
            options={eventOptions}
            onChange={(event) => change({ event, aggField: '', filter: null })}
          />
        </Part>
        <Part label="算什麼">
          <Choices
            label="算什麼"
            value={m}
            placeholder="算什麼"
            options={MEASURES}
            onChange={(measure) =>
              change({
                measure,
                aggField: '',
                text: '',
                max: '',
                operator: measure === 'LAST_OCCURRED' || measure === 'FIRST_OCCURRED' ? 'MORE_THAN_AGO' : 'GTE',
              })
            }
          />
        </Part>
        {(m === 'AGGREGATE' || m === 'DISTINCT') && (
          <Part label={m === 'AGGREGATE' ? '哪個數字' : '哪個屬性'}>
            <Choices
              label={m === 'AGGREGATE' ? '哪個數字' : '哪個屬性'}
              value={draft.aggField}
              placeholder="選一個"
              options={properties.map((f) => ({ value: f.ref, label: fieldName(f) }))}
              onChange={(aggField) => change({ aggField })}
            />
            {m === 'AGGREGATE' && <Choices label="怎麼算" value={draft.fn} options={FUNCTIONS} onChange={(fn) => change({ fn })} />}
          </Part>
        )}
        {counted && (
          <Part label="比較">
            <Choices label="比較" value={draft.operator} options={NUMBER_COMPARE} onChange={(operator) => change({ operator })} />
            {draft.operator === 'BETWEEN' ? input('最小', 'text') : input(valueLabel, 'text')}
            {draft.operator !== 'BETWEEN' && m !== 'AGGREGATE' && <span className="cs-w">{m === 'COUNT' ? '次' : '種'}</span>}
          </Part>
        )}
        {counted && draft.operator === 'BETWEEN' && (
          <Part label="到" before="到">
            {input('最大', 'max')}
          </Part>
        )}
        {last && (
          <Part label="比較">
            <Choices label="比較" value={draft.operator} options={AGO_COMPARE} onChange={(operator) => change({ operator })} />
            <PeriodInput period={draft} invalid={invalid} onChange={change} />
          </Part>
        )}
        {m && !last && <TimeControls draft={draft} invalid={invalid} />}
      </div>
      {last && <UnitNote period={draft} />}
      {!last && draft.time.kind === 'RELATIVE' && <UnitNote period={draft.time} />}
      {!last && draft.time.kind === 'PROFILE' && <UnitNote period={draft.time} />}
      {!last && draft.time.kind === 'ABSOLUTE' && <ZoneNote inclusive />}
      {last && draft.event && <p className="cd-ref">從來沒有「{eventName(names.event(draft.event))}」的人不算在內。</p>}
      {dict.events?.length === 0 && <p className="cd-ref">管理員還沒啟用任何事件。</p>}
      {draft.event &&
        (draft.filter ? (
          <EventFilter group={draft.filter} event={draft.event} onClear={() => change({ filter: null })} />
        ) : (
          <div>
            <button type="button" className="btn link sm" onClick={() => change({ filter: emptyGroup('AND', [emptyAttribute()]) })}>
              <LucideIcon name="list-filter" />
              只算某些事件
            </button>
          </div>
        ))}
    </>
  )
}
