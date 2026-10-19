import { useSyncExternalStore } from 'react'

function currentPath() {
  return window.location.pathname.replace(/\/+$/, '') || '/'
}

function subscribe(callback) {
  window.addEventListener('popstate', callback)
  return () => window.removeEventListener('popstate', callback)
}

export function usePathname() {
  return useSyncExternalStore(subscribe, currentPath)
}

export function navigate(path) {
  window.history.pushState(null, '', path)
  window.dispatchEvent(new Event('popstate'))
  window.scrollTo({ top: 0, behavior: 'auto' })
}

export function followInternalLink(event, path) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return
  event.preventDefault()
  navigate(path)
}
