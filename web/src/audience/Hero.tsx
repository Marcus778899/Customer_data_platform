// 白話句：受眾的門面
import { useState } from 'react'
import { LucideIcon } from '../components/LucideIcon'
import type { Part, Sentence } from './say'
import { sentenceText } from './say'

function Parts({ parts }: { parts: Part[] }) {
  return parts.map((p, i) =>
    p.gap ? (
      <span className="gap" key={i}>
        {p.t}
      </span>
    ) : p.b ? (
      <b key={i}>{p.t}</b>
    ) : (
      <span key={i}>{p.t}</span>
    ),
  )
}

export function Hero({ sentence, big, copy }: { sentence: Sentence; big?: boolean; copy?: boolean }) {
  const [done, setDone] = useState<string | null>(null)
  const text = sentenceText(sentence)
  return (
    <div className={`au-hero${big ? ' big' : ''}`}>
      <p className="lead">
        這個受眾是
        {copy && (
          <button
            type="button"
            className="btn link sm"
            onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(text), () => undefined)}
          >
            <LucideIcon name="copy" />
            {done === text ? '已複製' : '複製這句話'}
          </button>
        )}
      </p>
      <p className="au-say" aria-live="polite">
        <Parts parts={sentence.main} />
        {sentence.ex.length > 0 && (
          <span className="ex">
            <Parts parts={sentence.ex} />
          </span>
        )}
      </p>
    </div>
  )
}
