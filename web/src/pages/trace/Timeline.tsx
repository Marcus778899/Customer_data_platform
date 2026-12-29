import { LucideIcon } from '../../components/LucideIcon'
import { Icon } from './Icons'
import type { StepVM } from './model'

/** 狀態字前置圖示（跟流程圖、標頭徽章同一種畫法） */
const LABEL_ICON: Partial<Record<StepVM['kind'], string>> = { cancel: 'ban', stopped: 'stop', err: 'alert' }

export function Timeline({ steps }: { steps: StepVM[] }) {
  return (
    <>
      <h2 className="sec">走過的步驟</h2>
      <ol className="steps2" aria-label="這位客戶在旅程中的步驟，由舊到新">
        {steps.map((s) => (
          <li key={s.key} className={`step ${s.kind}`} aria-current={s.kind === 'now' ? 'step' : undefined}>
            <span className="dot">
              {s.kind === 'unsent' ? <LucideIcon name="bell-off" /> : <Icon name={s.kind === 'cancel' ? 'mailx' : s.icon} size={18} />}
            </span>
            <div className="sbody">
              <div className="stitle">
                <strong>{s.title}</strong>
                <span className="slab">
                  {s.kind === 'unsent' && <LucideIcon name="bell-off" />}
                  {LABEL_ICON[s.kind] && <Icon name={LABEL_ICON[s.kind]!} size={12} strokeWidth={2.5} />}
                  {s.label}
                </span>
                {s.visit !== undefined && <span className="svisit">第 {s.visit} 次經過</span>}
              </div>
              {s.desc && <p className="sdesc">{s.desc}</p>}
              {s.time && <p className="stime muted">{s.time}</p>}
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}
