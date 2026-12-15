import { useSyncExternalStore } from 'react'
import { today } from './data'

const dayMs = 86_400_000

export const subscribeSeoulDate = (onChange: () => void) => {
  let timer: number
  const refresh = () => {
    window.clearTimeout(timer)
    const midnight = Date.parse(today() + 'T00:00:00+09:00') + dayMs
    timer = window.setTimeout(refresh, Math.max(1, midnight - Date.now()))
    onChange()
  }

  refresh()
  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('focus', refresh)
  window.addEventListener('pageshow', refresh)
  return () => {
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', refresh)
    window.removeEventListener('focus', refresh)
    window.removeEventListener('pageshow', refresh)
  }
}

export const useSeoulDate = () => useSyncExternalStore(subscribeSeoulDate, today)
