// 退訂規則寫成一句話：「行銷同意」是「否」，就加入封鎖名單
import { Fragment } from 'react'
import type { FieldDefinition } from '../../api/types'

/** 是否欄位的值是 true／false，畫面寫是／否 */
export const valueLabel = (v: string, boolean: boolean) => (boolean ? (v === 'true' ? '是' : v === 'false' ? '否' : v) : v)
export const isBoolean = (field: FieldDefinition | undefined, values: string[] | null) =>
  field ? field.data_type === 'BOOLEAN' : values?.length === 1 && (values[0] === 'true' || values[0] === 'false')

/** 「退訂」、「停用」或「黑名單」 */
export const quotedText = (values: string[], boolean: boolean) =>
  values.map((v, i) => `${i === 0 ? '' : i === values.length - 1 ? '或' : '、'}「${valueLabel(v, boolean)}」`).join('')

function Quoted({ values, boolean }: { values: string[]; boolean: boolean }) {
  return (
    <>
      {values.map((v, i) => (
        <Fragment key={v}>
          {i > 0 && (i === values.length - 1 ? '或' : '、')}「<em className={v.length <= 12 ? 'nw' : undefined}>{valueLabel(v, boolean)}</em>」
        </Fragment>
      ))}
    </>
  )
}

export function RuleSentence({
  name,
  values,
  boolean,
  tail = true,
}: {
  name: string
  values: string[] | null
  boolean: boolean
  /** 移除過的規則只寫條件 */
  tail?: boolean
}) {
  return (
    <p className="sup-say">
      「{name}」
      {values === null ? (
        <em className="nw">有填</em>
      ) : (
        <>
          是
          <Quoted values={values} boolean={boolean} />
        </>
      )}
      {tail && (
        <>
          ，<span className="nw">就加入封鎖名單</span>
        </>
      )}
    </p>
  )
}
