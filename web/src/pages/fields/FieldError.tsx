import { LucideIcon } from '../../components/LucideIcon'

export function FieldError({ id, message }: { id?: string; message: string | null | undefined }) {
  if (!message) return null
  return (
    <p className="ferr" role="alert" id={id}>
      <LucideIcon name="circle-alert" />
      <span>{message}</span>
    </p>
  )
}
