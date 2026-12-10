import { Accordion } from '@oddmash/ui/accordion'
import { Alert } from '@oddmash/ui/alert'
import { InlineLoading } from '@oddmash/ui/inline-loading'
import { Button } from '@oddmash/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { Select } from '@oddmash/ui/select'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { ChevronRight } from 'lucide-react'
import { useId } from 'react'
import type { ComponentProps, ReactNode } from 'react'

export const ErrorMessage = ({ error }: { error: unknown }) => error
  ? <Alert tone="danger" role="alert">{error instanceof Error ? error.message : '작업에 실패했어요.'}</Alert> : null

export const QueryMessage = ({ pending, error, retry }: { pending: boolean; error: unknown; retry: () => void }) => pending
  ? <InlineLoading label="불러오는 중이에요." />
  : error ? <div className="space-y-3"><ErrorMessage error={error} /><Button onClick={retry}>다시 시도</Button></div> : null

export const Field = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Input>, 'id'>) => {
  const id = useId()
  return <label htmlFor={id} className="nr-field grid min-w-0 gap-1.5 text-sm font-medium">{label}<Input {...props} id={id} /></label>
}
export const Note = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Textarea>, 'id'>) => {
  const id = useId()
  return <label htmlFor={id} className="nr-field grid min-w-0 gap-1.5 text-sm font-medium">{label}<Textarea {...props} rows={props.rows ?? 3} id={id} /></label>
}
export const Choice = ({ name, label, options, defaultValue }: {
  name: string; label: string; options: [string, string][]; defaultValue?: string | null
}) => {
  const id = useId()
  const initialValue = options.some(([value]) => value === defaultValue) ? defaultValue : options[0]?.[0]
  return <label htmlFor={id} className="nr-field grid min-w-0 gap-1.5 text-sm font-medium">{label}
    <Select key={initialValue} id={id} aria-label={label} name={name} defaultValue={initialValue ?? undefined}
      placeholder="선택" options={options.map(([value, text]) => ({ value, label:text }))} />
  </label>
}

export const StableButtonLabel = ({ pending, text, pendingText = '저장 중…' }: {
  pending: boolean; text: string; pendingText?: string
}) => <span className="nr-stable-label">
  <span aria-hidden="true">{text}</span><span aria-hidden="true">{pendingText}</span>
  <span>{pending ? pendingText : text}</span>
</span>

export const SaveForm = ({ children, pending, error, onSubmit, text = '저장', after }: {
  children: ReactNode; pending: boolean; error?: unknown; onSubmit: (form: FormData) => void; text?: string; after?: ReactNode
}) => <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSubmit(new FormData(event.currentTarget)) }}>
  <fieldset disabled={pending} className="min-w-0 space-y-3 border-0 p-0">{children}</fieldset>
  <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={pending}><StableButtonLabel pending={pending} text={text} /></Button>{after}</div>
  <ErrorMessage error={error} />
</form>

export const Fold = ({ title, children }: { title: string; children: ReactNode }) =>
  <Accordion className="nr-fold" data-om-motion="none"
    summary={<><ChevronRight aria-hidden="true" className="nr-fold-icon" /><span>{title}</span></>}>
    {children}
  </Accordion>

export const ConfirmDelete = ({ label, title, detail, disabled, onConfirm }: {
  label: string; title: string; detail: string; disabled?: boolean; onConfirm: () => void
}) => <Dialog>
  <DialogTrigger asChild><Button size="sm" variant="ghost" disabled={disabled}>{label}</Button></DialogTrigger>
  <DialogContent role="alertdialog" className="space-y-4">
    <div>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription className="break-words text-sm text-muted">{detail}</DialogDescription>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <DialogClose asChild><Button size="sm" variant="secondary">취소</Button></DialogClose>
      <DialogClose asChild><Button size="sm" onClick={onConfirm}>삭제</Button></DialogClose>
    </div>
  </DialogContent>
</Dialog>
