import { AppLink } from '../components/AppLink'
import { Choices } from './Choices'
import { useEditor } from './context'
import { audienceName } from './say'

/** 選受眾（不列自己）；一個都沒有時給「新增受眾」 */
export function AudienceSelect({
  label,
  value,
  onChange,
  invalid,
}: {
  label: string
  value: string
  onChange: (id: string) => void
  invalid?: boolean
}) {
  const { dict, names, selfId } = useEditor()
  const list = (dict.audiences ?? []).filter((a) => a.segment_id !== selfId)
  const options = list.map((a) => ({ value: a.segment_id, label: a.name }))
  if (value && !list.some((a) => a.segment_id === value)) options.push({ value, label: audienceName(names, value) })
  return (
    <>
      <Choices
        label={label}
        value={value}
        placeholder={dict.audiences || dict.audiencesError ? '選一個受眾' : '載入中…'}
        disabled={!dict.audiences && !dict.audiencesError}
        options={options}
        invalid={invalid}
        onChange={onChange}
      />
      {dict.audiences && options.length === 0 && (
        <span className="cs-w">
          還沒有受眾。<AppLink to="/audience/new">新增受眾</AppLink>
        </span>
      )}
    </>
  )
}
