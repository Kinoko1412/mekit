// Minimal JSBridge client following the ME Open Platform "Unified JSBridge Integration Guide".
// H5 -> App: invokeAppFunction(method, params). App -> H5: window.MeConnect({method, params}).
type Params = Record<string, any>
type Listener = (p: Params) => void
const listeners = new Map<string, Set<Listener>>()

export interface UserInfo {
  result: boolean
  token?: string
  way?: 'ANDROID' | 'IOS'
  langH5?: string
  address?: string
  nation?: string
  authNation?: string
  authStatus?: string
  [k: string]: unknown
}

export function installMeConnect() {
  const w = window as any
  const prev = w.MeConnect
  w.MeConnect = (msg: any) => {
    if (msg && msg.method) {
      listeners.get(msg.method)?.forEach((fn) => fn(msg.params ?? {}))
    }
    if (typeof prev === 'function') prev(msg)
  }
}

/** Returns true if a message was handed to a native channel. */
export function invokeAppFunction(method: string, params: Params): boolean {
  const w = window as any
  const payload = JSON.stringify({ method, params })
  try {
    if (w.flutter_inappwebview?.callHandler) { w.flutter_inappwebview.callHandler('jsToApp', payload); return true }
    if (w.webkit?.messageHandlers?.jsToApp?.postMessage) { w.webkit.messageHandlers.jsToApp.postMessage(payload); return true }
    for (const k of ['jsToApp', 'JSBright', 'MyKotlinObject']) {
      if (w[k]?.postMessage) { w[k].postMessage(payload); return true }
    }
  } catch { /* fall through */ }
  return false
}

export function hasHost(): boolean {
  const w = window as any
  return !!(w.flutter_inappwebview?.callHandler || w.webkit?.messageHandlers?.jsToApp || w.jsToApp || w.JSBright || w.MyKotlinObject)
}

export function call<T = Params>(method: string, params: Params = {}, timeoutMs = 5000): Promise<T> {
  const methodId = location.hash.replace('#', '').split('?')[0] + Date.now().toString() + Math.floor(Math.random() * 1000)
  return new Promise<T>((resolve, reject) => {
    const set = listeners.get(method) ?? new Set<Listener>()
    listeners.set(method, set)
    const timer = setTimeout(() => { set.delete(fn); reject(new Error(`Timeout: ME Pass did not answer "${method}" in ${timeoutMs / 1000}s`)) }, timeoutMs)
    const fn: Listener = (p) => {
      if (p.methodId && p.methodId !== methodId) return // another concurrent call
      clearTimeout(timer); set.delete(fn); resolve(p as T)
    }
    set.add(fn)
    if (!invokeAppFunction(method, { method, methodId, ...params })) {
      clearTimeout(timer); set.delete(fn)
      reject(new Error('NOT_IN_HOST: ME Pass container not detected'))
    }
  })
}

export const getUserInfo = () => call<UserInfo>('getUserInfo')
