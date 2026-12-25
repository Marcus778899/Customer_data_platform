import { Fragment } from 'react'

/** 代碼只在「_」「.」後斷行（#356） */
export function Code({ value }: { value: string }) {
  const parts = value.split(/(?<=[_.])/)
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p}
        </Fragment>
      ))}
    </>
  )
}
