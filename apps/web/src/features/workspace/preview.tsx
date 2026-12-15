import { Button } from '@oddmash/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@oddmash/ui/dialog'
import { ExternalLink, PanelRight, X } from 'lucide-react'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { desktop } from '../../platform/desktop'
import { ErrorMessage } from './controls'
import { LoadingRows } from './loading'
import { Icon } from './presentation'
import { figmaEmbedUrl } from './preview-url'

type Preview =
  | { kind: 'link'; title: string; url: URL; embed: string | null }
  | { kind: 'pdf'; title: string; load: () => Promise<Blob>; download: (blob: Blob) => Promise<void> }

const PreviewContext = createContext<((item: Preview, trigger: HTMLElement) => void) | null>(null)
export const usePreview = () => useContext(PreviewContext)

const narrow = '(max-width: 63.99rem)'
const reducedMotion = '(prefers-reduced-motion: reduce)'
const previewTransitionMs = 240
const isNarrow = () => matchMedia(narrow).matches
const subscribeWidth = (notify: () => void) => {
  const media = matchMedia(narrow)
  media.addEventListener('change',notify)
  return () => media.removeEventListener('change',notify)
}
const description = (item: Preview) => item.kind === 'pdf' ?
  '미리보기가 보이지 않으면 PDF를 내려받아 열 수 있어요.' : item.embed ?
    'Figma 원본이에요. 권한이나 로그인 때문에 보이지 않으면 Figma에서 열어 주세요.' :
    '사이트에서 미리보기를 허용하지 않으면 새 탭에서 열어 주세요.'

const PreviewPdf = ({ item }: { item: Extract<Preview,{kind:'pdf'}> }) => {
  const [pdf,setPdf] = useState<{url:string; blob:Blob}>()
  const [error,setError] = useState<unknown>()
  useEffect(() => {
    let active = true
    let url: string | undefined
    void item.load().then(async (blob) => {
      if (!active) return
      if (await blob.slice(0,5).text() !== '%PDF-') throw new Error('PDF 형식을 확인할 수 없어요.')
      if (!active) return
      url = URL.createObjectURL(new Blob([blob],{type:'application/pdf'}))
      setPdf({url,blob})
    }).catch((reason: unknown) => { if (active) setError(reason) })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  },[item])
  return <>
    {pdf && <div className="nr-preview-actions">
      <Button size="sm" variant="secondary" onClick={() => void item.download(pdf.blob).catch(setError)}>PDF 내려받기</Button>
    </div>}
    {error != null && <ErrorMessage error={error} />}
    {pdf ? <iframe src={pdf.url} title={item.title} /> : !error &&
      <LoadingRows label="PDF를 불러오는 중이에요." count={2} />}
  </>
}

const PreviewLink = ({ item }: { item: Extract<Preview,{kind:'link'}> }) => {
  const src = item.embed ?? (item.url.protocol === 'https:' ? item.url.href : null)
  return <>
    <div className="nr-preview-actions">
      <a className="nr-secondary-link" href={item.url.href} target="_blank" rel="noreferrer">
        <Icon icon={ExternalLink} />{item.embed ? 'Figma에서 열기' : '새 탭에서 열기'}
      </a>
    </div>
    {src ? <iframe title={item.title} src={src} referrerPolicy="no-referrer"
      sandbox={item.embed ? 'allow-scripts allow-same-origin' : 'allow-scripts'} /> :
      <p className="text-sm text-muted">이 링크는 앱 안에서 열 수 없어요.</p>}
  </>
}

const PreviewLayout = ({ children }: { children: ReactNode }) => {
  const [selection,setSelection] = useState<{item:Preview; revision:number; open:boolean} | null>(null)
  const closingTimer = useRef<number>(undefined)
  const restoreAnimation = useRef<number>(undefined)
  const trigger = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const mobile = useSyncExternalStore(subscribeWidth,isNarrow)
  const item = selection?.item
  const desktopOpen = Boolean(selection?.open && !mobile)
  const close = () => {
    if (mobile || matchMedia(reducedMotion).matches) setSelection(null)
    else {
      setSelection(current => current && {...current,open:false})
      closingTimer.current = window.setTimeout(() => setSelection(null),previewTransitionMs)
    }
    const returnTarget = trigger.current
    restoreAnimation.current = requestAnimationFrame(() => {
      if (returnTarget?.isConnected && trigger.current === returnTarget) returnTarget.focus({preventScroll:true})
    })
  }
  useEffect(() => () => {
    window.clearTimeout(closingTimer.current)
    if (restoreAnimation.current !== undefined) cancelAnimationFrame(restoreAnimation.current)
  },[])
  useLayoutEffect(() => {
    if (desktopOpen) closeButton.current?.focus({preventScroll:true})
  },[selection,desktopOpen])
  const body = selection && <div className="nr-preview-body" key={selection.revision}>
    {selection.item.kind === 'pdf' ? <PreviewPdf item={selection.item} /> : <PreviewLink item={selection.item} />}
  </div>
  return <PreviewContext.Provider value={(next,button) => {
    window.clearTimeout(closingTimer.current)
    if (restoreAnimation.current !== undefined) cancelAnimationFrame(restoreAnimation.current)
    trigger.current = button
    setSelection((previous) => ({item:next,revision:(previous?.revision ?? 0)+1,open:true}))
  }}>
    <div className="nr-preview-layout" data-preview={desktopOpen || undefined}>
      <div className="nr-preview-workspace">{children}</div>
      {mobile ? item && selection?.open && <Dialog open onOpenChange={(open) => { if (!open) close() }}>
        <DialogContent className="nr-preview-mobile" data-om-motion="none" onOpenAutoFocus={(event) => {
          event.preventDefault()
          closeButton.current?.focus({preventScroll:true})
        }} onCloseAutoFocus={(event) => event.preventDefault()}>
          <header className="nr-preview-heading">
            <DialogTitle>{item.title}</DialogTitle>
            <Button ref={closeButton} size="sm" variant="danger" onClick={close} aria-label="미리보기 닫기"><Icon icon={X} /></Button>
          </header>
          <DialogDescription className="text-sm text-muted">{description(item)}</DialogDescription>
          {body}
        </DialogContent>
      </Dialog> : <div className="nr-preview-side" inert={!desktopOpen}>
        {item && <aside className="nr-preview-desktop" aria-label="미리보기" onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); close() }
        }}>
          <header className="nr-preview-heading">
            <h2>{item.title}</h2>
            <Button ref={closeButton} size="sm" variant="danger" onClick={close} aria-label="미리보기 닫기"><Icon icon={X} /></Button>
          </header>
          <p className="text-sm text-muted">{description(item)}</p>
          {body}
        </aside>}
      </div>}
    </div>
  </PreviewContext.Provider>
}

export const WorkspacePreview = ({ children }: { children: ReactNode }) => {
  const { pathname,search } = useLocation()
  return <PreviewLayout key={pathname+search}>{children}</PreviewLayout>
}

export const LinkPreviewButton = ({ url, title, label }: { url: URL; title: string; label: string }) => {
  const open = usePreview()
  const embed = figmaEmbedUrl(url)
  return open && !desktop ?
    <Button size="sm" variant="secondary" onClick={(event) => open({kind:'link',title,url,embed},event.currentTarget)}>
      <Icon icon={PanelRight} />{label}
    </Button> : <a className="nr-secondary-link" href={url.href} target="_blank" rel="noreferrer">
      <Icon icon={ExternalLink} />{embed ? 'Figma에서 열기' : '새 탭에서 열기'}
    </a>
}
