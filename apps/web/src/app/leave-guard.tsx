import { Button } from '@oddmash/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@oddmash/ui/dialog'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useBlocker } from 'react-router'
import { desktop, setDesktopLeaveGuard } from '../platform/desktop'

const LeaveGuardContext = createContext<{
  setDraft: (id: symbol, dirty: boolean) => void
  requestDiscard: (proceed: () => void) => void
  requestLogout: (logout: () => void) => void
} | null>(null)

export const useLeaveGuard = () => {
  const guard = useContext(LeaveGuardContext)
  if (!guard) throw new Error('LeaveGuard is missing')
  return guard
}

export const useDraftGuard = (dirty: boolean) => {
  const { setDraft } = useLeaveGuard()
  const id = useRef(Symbol('draft'))
  const update = useCallback((next: boolean) => setDraft(id.current,next),[setDraft])
  useEffect(() => {
    update(dirty)
    return () => update(false)
  },[dirty,update])
  return update
}

export const LeaveGuard = ({ children }: { children: ReactNode }) => {
  const drafts = useRef(new Set<symbol>())
  const trigger = useRef<HTMLElement | null>(null)
  const [dirty,setDirty] = useState(false)
  const [discard,setDiscard] = useState<(() => void) | null>(null)
  const [logout,setLogout] = useState<(() => void) | null>(null)
  const queryClient = useQueryClient()
  const saving = useIsMutating() > 0
  const setDraft = useCallback((id: symbol, next: boolean) => {
    if (next) drafts.current.add(id)
    else drafts.current.delete(id)
    setDirty(drafts.current.size > 0)
  },[])
  const blocker = useBlocker(({ currentLocation,nextLocation }) => {
    if (currentLocation.pathname === nextLocation.pathname || (!drafts.current.size && !queryClient.isMutating())) return false
    if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    return true
  })
  useEffect(() => {
    if (desktop) void setDesktopLeaveGuard(dirty,saving).catch(() => undefined)
  },[dirty,saving])
  useEffect(() => {
    if (!dirty && !saving) return
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload',protect)
    return () => window.removeEventListener('beforeunload',protect)
  },[dirty,saving])

  const dialogOpen = Boolean(discard || logout || blocker.state === 'blocked')
  const copy = {
    title: saving ? '저장 작업이 진행 중이에요' : logout ? '로그아웃할까요?' : discard ? '저장하지 않은 입력을 버리고 편집할까요?' : '이 페이지에서 나갈까요?',
    description: saving ? '작업이 끝난 뒤 다시 시도해 주세요.' : dirty ? '아직 저장하지 않은 변경 사항이 사라져요.' : '다시 사용하려면 로그인해야 해요.',
    confirmLabel: saving ? null : logout ? '로그아웃' : discard ? '입력 버리고 편집' : '나가기',
  }
  const [closingCopy,setClosingCopy] = useState(copy)
  const displayedCopy = dialogOpen ? copy : closingCopy

  const dismiss = () => {
    setClosingCopy(copy)
    setLogout(null)
    setDiscard(null)
    if (blocker.state === 'blocked') blocker.reset()
  }
  const confirm = () => {
    if (queryClient.isMutating() > 0) return
    setClosingCopy(copy)
    trigger.current = null
    if (logout) {
      setLogout(null)
      logout()
    } else if (discard) {
      setDiscard(null)
      discard()
    } else if (blocker.state === 'blocked') blocker.proceed()
  }
  const requestDiscard = (proceed: () => void) => {
    if (!drafts.current.size && !queryClient.isMutating()) {
      proceed()
      return
    }
    if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    setDiscard(() => proceed)
  }
  const requestLogout = (callback: () => void) => {
    if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement
    setLogout(() => callback)
  }
  return <LeaveGuardContext.Provider value={{setDraft,requestDiscard,requestLogout}}>
    {children}
    <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) dismiss() }}>
      <DialogContent role="alertdialog" className="space-y-4" onCloseAutoFocus={(event) => {
        if (trigger.current?.isConnected) {
          event.preventDefault()
          trigger.current.focus()
        }
        trigger.current = null
      }}>
        <DialogTitle>{displayedCopy.title}</DialogTitle>
        <DialogDescription>{displayedCopy.description}</DialogDescription>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant={displayedCopy.confirmLabel ? 'secondary' : 'danger'} onClick={dismiss}>{displayedCopy.confirmLabel ? '취소' : '확인'}</Button>
          {displayedCopy.confirmLabel && <Button onClick={confirm}>{displayedCopy.confirmLabel}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  </LeaveGuardContext.Provider>
}
