import { invoke, isTauri } from '@tauri-apps/api/core'

export const desktop = isTauri()
export const desktopCallback = 'nextrole://auth/callback'
export const setDesktopLeaveGuard = (dirty: boolean, saving: boolean) =>
  invoke<void>('set_leave_guard', { dirty,saving })
export const desktopStorage = {
  getItem: (key: string) => invoke<string | null>('auth_storage_get', { key }),
  setItem: (key: string, value: string) => invoke<void>('auth_storage_set', { key,value }),
  removeItem: (key: string) => invoke<void>('auth_storage_remove', { key }),
}

export const openAuthUrl = (url: string) => desktop ? invoke<void>('open_auth_url',{url}) : Promise.resolve().then(() => window.location.assign(url))

export const desktopCallbackParams = (raw: string): URLSearchParams | null => {
  try {
    const uri = new URL(raw)
    return uri.protocol==='nextrole:' && uri.hostname==='auth' && uri.pathname==='/callback' &&
      !uri.username && !uri.password && !uri.port && !uri.hash ? uri.searchParams : null
  } catch { return null }
}

export const watchDesktopCallback = async (receive: (params: URLSearchParams) => void) => {
  const { getCurrent,onOpenUrl } = await import('@tauri-apps/plugin-deep-link')
  const handle = (urls: string[]) => {
    for (const raw of urls) {
      const params = desktopCallbackParams(raw)
      if (params) { receive(params); break }
    }
  }
  const stop = await onOpenUrl(handle)
  try { handle(await getCurrent() ?? []) } catch (error) { stop(); throw error }
  return stop
}
