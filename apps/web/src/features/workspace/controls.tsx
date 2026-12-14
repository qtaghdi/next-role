import { Accordion } from '@oddmash/ui/accordion'
import { Alert } from '@oddmash/ui/alert'
import { Button } from '@oddmash/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { Select } from '@oddmash/ui/select'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { ChevronRight } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { useDraftGuard } from '../../app/leave-guard'

export const ErrorMessage = ({ error }: { error: unknown }) => error
  ? <Alert tone="danger" role="alert">{error instanceof Error ? error.message : '작업에 실패했어요.'}</Alert> : null

export const QueryError = ({ error, retry }: { error: unknown; retry: () => void }) => error
  ? <div className="space-y-3"><ErrorMessage error={error} /><Button onClick={retry}>다시 시도</Button></div> : null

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

const formSnapshot = (data: FormData) => JSON.stringify(Array.from(data,([name,value]) =>
  [name,typeof value === 'string' ? value : value.name ? [value.name,value.size,value.type,value.lastModified] : null]))

export const SaveForm = ({ children, pending, error, onSubmit, text = '저장', after, showSubmit = true }: {
  children: ReactNode; pending: boolean; error?: unknown; onSubmit: (form: FormData) => Promise<unknown>; text?: string; after?: ReactNode; showSubmit?: boolean
}) => {
  const form = useRef<HTMLFormElement>(null)
  const baseline = useRef<string | null>(null)
  const [dirty,setDirty] = useState(false)
  useDraftGuard(dirty)
  useLayoutEffect(() => {
    if (!pending && !dirty && form.current) baseline.current = formSnapshot(new FormData(form.current))
  })
  return <form ref={form} className="space-y-3"
    onChange={(event) => setDirty(formSnapshot(new FormData(event.currentTarget)) !== baseline.current)}
    onSubmit={(event) => {
      event.preventDefault()
      if (pending) return
      const data = new FormData(event.currentTarget)
      void onSubmit(data).then(() => setDirty(false)).catch(() => { /* The mutation renders the error. */ })
    }}>
  <fieldset disabled={pending} className="min-w-0 space-y-3 border-0 p-0">{children}</fieldset>
  {(showSubmit || after) && <div className="flex flex-wrap items-center gap-3">{showSubmit && <Button type="submit" disabled={pending}><StableButtonLabel pending={pending} text={text} /></Button>}{after}</div>}
  <ErrorMessage error={error} />
</form>
}

export const Fold = ({ title, children, open, onToggle }: {
  title: string; children: ReactNode; open?: boolean; onToggle?: (open: boolean) => void
}) =>
  <Accordion className="nr-fold" data-om-motion="none" open={open}
    onClick={open !== undefined && onToggle ? (event) => {
      if (event.target instanceof Node && event.currentTarget.firstElementChild?.contains(event.target)) {
        event.preventDefault()
        onToggle(!event.currentTarget.open)
      }
    } : undefined}
    onToggle={onToggle ? (event) => {
      if (event.target === event.currentTarget) onToggle(event.currentTarget.open)
    } : undefined}
    summary={<><ChevronRight aria-hidden="true" className="nr-fold-icon" /><span>{title}</span></>}>
    {children}
  </Accordion>

export const ConfirmAction = ({ label, title, detail, confirmLabel, disabled, destructive = false, onConfirm }: {
  label: string; title: string; detail: string; confirmLabel: string; disabled?: boolean; destructive?: boolean; onConfirm: () => void
}) => <Dialog>
  <DialogTrigger asChild><Button size="sm" variant="ghost" className={destructive ? 'nr-destructive' : undefined} disabled={disabled}>{label}</Button></DialogTrigger>
  <DialogContent role="alertdialog" className="space-y-4">
    <div>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription className="break-words text-sm text-muted">{detail}</DialogDescription>
    </div>
    <div className="flex flex-wrap justify-end gap-2">
      <DialogClose asChild><Button size="sm" variant="secondary">취소</Button></DialogClose>
      <DialogClose asChild><Button size="sm" variant={destructive ? 'secondary' : 'primary'} className={destructive ? 'nr-destructive nr-destructive-confirm' : undefined} onClick={onConfirm}>{confirmLabel}</Button></DialogClose>
    </div>
  </DialogContent>
</Dialog>

export const ConfirmDelete = (props: Omit<ComponentProps<typeof ConfirmAction>,'confirmLabel'>) =>
  <ConfirmAction {...props} destructive confirmLabel="삭제" />
