import { Accordion } from '@oddmash/ui/accordion'
import { Alert, AlertDialog } from '@oddmash/ui/alert'
import { Button } from '@oddmash/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { useToast } from '@oddmash/ui/toast-provider'
import { Field as FormField } from '@oddmash/ui/field'
import { FilePicker } from '@oddmash/ui/file-picker'
import { Select } from '@oddmash/ui/select'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { ChevronRight, Plus } from 'lucide-react'
import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { useDraftGuard, useLeaveGuard } from '../../app/leave-guard'

export const ErrorMessage = ({ error }: { error: unknown }) => error
  ? <Alert tone="danger" role="alert">{error instanceof Error ? error.message : '작업에 실패했어요.'}</Alert> : null

export const QueryError = ({ error, retry }: { error: unknown; retry: () => void }) => error
  ? <div className="space-y-3"><ErrorMessage error={error} /><Button onClick={retry}>다시 시도</Button></div> : null

export const Field = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Input>, 'id'>) => {
  const id = useId()
  return <label htmlFor={id} className="nr-field grid min-w-0 gap-1.5 text-sm font-medium">{label}<Input {...props} id={id} /></label>
}
const FormChangeContext = createContext<(() => void) | null>(null)
const fileLabels = { choose:'파일 선택', replace:'파일 바꾸기', remove:'선택한 파일 제거', empty:'선택한 파일 없음' }

export const FileField = ({ label, description, error, reserveErrorSpace, onFileChange, ...props }: {
  label: string; description?: string; error?: string; reserveErrorSpace?: boolean
} & Omit<ComponentProps<typeof FilePicker>,'labels'|'locale'>) => {
  const syncDirty = useContext(FormChangeContext)
  return <FormField legend={label} description={description} error={error} variant="plain" reserveErrorSpace={reserveErrorSpace} className="nr-file-field">
    {(control) => <FilePicker {...props} {...control} locale="ko-KR" labels={fileLabels}
      onFileChange={(file) => { syncDirty?.(); onFileChange?.(file) }} />}
  </FormField>
}

export const Note = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Textarea>, 'id'>) => {
  const id = useId()
  return <div className="nr-field grid min-w-0 gap-1.5 text-sm font-medium">
    <label htmlFor={id}>{label}</label>
    <Textarea {...props} rows={props.rows ?? 3} id={id} />
  </div>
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

export const SaveForm = ({ children, pending, error, onSubmit, onSaved, text = '저장', after, showSubmit = true }: {
  children: ReactNode; pending: boolean; error?: unknown; onSubmit: (form: FormData) => Promise<unknown>; onSaved?: () => void; text?: string; after?: ReactNode; showSubmit?: boolean
}) => {
  const form = useRef<HTMLFormElement>(null)
  const baseline = useRef<string | null>(null)
  const [dirty,setDirty] = useState(false)
  const updateDraft = useDraftGuard(dirty)
  const syncDirty = () => {
    if (form.current) setDirty(formSnapshot(new FormData(form.current)) !== baseline.current)
  }
  useLayoutEffect(() => {
    if (!pending && !dirty && form.current) baseline.current = formSnapshot(new FormData(form.current))
  })
  return <form ref={form} className="space-y-3"
    onChange={syncDirty}
    onSubmit={(event) => {
      event.preventDefault()
      if (pending) return
      const data = new FormData(event.currentTarget)
      void onSubmit(data).then(() => {
        updateDraft(false)
        setDirty(false)
        onSaved?.()
      }).catch(() => { /* The mutation renders the error. */ })
    }}>
  <fieldset disabled={pending} className="min-w-0 space-y-3 border-0 p-0"><FormChangeContext.Provider value={syncDirty}>{children}</FormChangeContext.Provider></fieldset>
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

export const FormAction = ({ label, title = label, addIcon, success, children }: {
  label: string; title?: string; addIcon?: boolean; success: string; children: (onSaved: () => void) => ReactNode
}) => {
  const [open,setOpen] = useState(false)
  const { requestDiscard } = useLeaveGuard()
  const { showToast } = useToast()
  return <Dialog open={open} onOpenChange={(next) => {
    if (next) setOpen(true)
    else requestDiscard(() => setOpen(false))
  }}>
    <DialogTrigger asChild>
      <Button type="button" size="sm" variant="secondary">
        {addIcon && <Plus aria-hidden="true" className="size-4" />}{label}
      </Button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined} className="max-h-[85dvh] space-y-4 overflow-y-auto">
      <DialogTitle>{title}</DialogTitle>
      {open && children(() => {
        setOpen(false)
        showToast({ title:success, tone:'success', dedupeKey:title })
      })}
      <div className="flex justify-end">
        <DialogClose asChild><Button type="button" size="sm" variant="danger">닫기</Button></DialogClose>
      </div>
    </DialogContent>
  </Dialog>
}

export const ConfirmAction = ({ label, title, detail, confirmLabel, disabled, destructive = false, onConfirm }: {
  label: string; title: string; detail: string; confirmLabel: string; disabled?: boolean; destructive?: boolean; onConfirm: () => void
}) => {
  const [open,setOpen] = useState(false)
  return <>
    <Button type="button" size="sm" variant="ghost" className={destructive ? 'nr-destructive' : undefined}
      disabled={disabled} aria-haspopup="dialog" onClick={() => setOpen(true)}>{label}</Button>
    <AlertDialog open={open} title={title} confirmLabel={confirmLabel} cancelLabel="취소"
      confirmTone={destructive ? 'danger' : 'default'} onCancel={() => setOpen(false)}
      onConfirm={() => { setOpen(false); onConfirm() }}>
      {detail}
    </AlertDialog>
  </>
}

export const ConfirmDelete = (props: Omit<ComponentProps<typeof ConfirmAction>,'confirmLabel'>) =>
  <ConfirmAction {...props} destructive confirmLabel="삭제" />
