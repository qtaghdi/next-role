import { ChevronDown } from 'lucide-react'
import { Icon } from './presentation'
import { Button } from '@oddmash/ui/button'
import { Input } from '@oddmash/ui/input'
import { Textarea } from '@oddmash/ui/textarea'
import { useState, useId } from 'react'
import type { ComponentProps, ReactNode } from 'react'

export const ErrorMessage = ({ error }: { error: unknown }) => error
  ? <p className="text-sm" role="alert">{error instanceof Error ? error.message : '작업에 실패했어요.'}</p> : null

export const QueryMessage = ({ pending, error, retry }: { pending: boolean; error: unknown; retry: () => void }) => pending
  ? <p role="status">불러오는 중이에요.</p>
  : error ? <div className="space-y-3"><ErrorMessage error={error} /><Button onClick={retry}>다시 시도</Button></div> : null

export const Field = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Input>, 'id'>) => {
  const id = useId()
  return <label htmlFor={id} className="grid gap-1.5 text-sm font-medium">{label}<Input {...props} id={id} /></label>
}
export const Note = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof Textarea>, 'id'>) => {
  const id = useId()
  return <label htmlFor={id} className="grid gap-1.5 text-sm font-medium">{label}<Textarea {...props} rows={props.rows ?? 3} id={id} /></label>
}
export const Choice = ({ name, label, options, defaultValue, required }: {
  name: string; label: string; options: [string, string][]; defaultValue?: string | null; required?: boolean
}) => {
  const id = useId()
  return <label htmlFor={id} className="grid gap-1.5 text-sm font-medium">{label}
    <select id={id} name={name} defaultValue={defaultValue ?? ''} required={required} className="min-w-0 rounded-md border border-line bg-surface px-2 py-2.5">
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  </label>
}

export const SaveForm = ({ children, pending, error, onSubmit, text = '저장', after }: {
  children: ReactNode; pending: boolean; error?: unknown; onSubmit: (form: FormData) => void; text?: string; after?: ReactNode
}) => <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); onSubmit(new FormData(event.currentTarget)) }}>
  <fieldset disabled={pending} className="min-w-0 space-y-3 border-0 p-0">{children}</fieldset>
  <ErrorMessage error={error} />
  <div className="flex flex-wrap items-center gap-3"><Button type="submit" disabled={pending}>{pending ? '저장 중…' : text}</Button>{after}</div>
</form>

export const Fold = ({ title, children }: { title: string; children: ReactNode }) => {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <div className="space-y-3"><Button aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>{title}<Icon icon={ChevronDown} className={`size-3.5 ${open ? "rotate-180" : ""}`} /></Button>
    {open && <div id={id}>{children}</div>}</div>
}
