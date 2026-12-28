import { useState } from 'react'
import { UploadSheet } from './UploadSheet'

/** 「再上傳一份」= 整張表單重來 */
export function UploadForm() {
  const [round, setRound] = useState(0)
  return <UploadSheet key={round} onAgain={() => setRound((n) => n + 1)} />
}
