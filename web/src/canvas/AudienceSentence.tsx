// 受眾入口面板：選到的受眾用一句話寫出來（設計稿 jc-audience .cd-ref）
import { fromDefinition } from '../audience/draft'
import { describe, sentenceText } from '../audience/say'
import { namesOf } from '../audience/useDictionary'
import { useCanvasDict } from './dictionary'

export function AudienceSentence({ segmentId }: { segmentId: string }) {
  const { dict } = useCanvasDict()
  const audience = dict?.audiences?.find((a) => a.segment_id === segmentId)
  if (!dict?.fields || !dict.events || !audience?.definition) return null
  const sentence = sentenceText(describe(fromDefinition(audience.definition), namesOf(dict, audience.references)))
  return <p className="cd-ref">{sentence}</p>
}
