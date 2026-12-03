import { useEffect } from "react"

// A login belongs to the browser tab it was made in. sessionStorage is cleared
// when the tab closes, so a new tab (or a reopened bookmark) must log in again.
const TAB_KEY = "vc-tab-signed-in"
const ACTIVITY_KEY = "vc-last-activity"

export const IDLE_LIMIT_MS = 30 * 60 * 1000

let holdCount = 0

export function isSessionHeld() {
  return holdCount > 0
}

function storageGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function storageSet(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value)
  } catch {
    // Storage can be unavailable in locked-down browser contexts.
  }
}

export function touchActivity() {
  storageSet(ACTIVITY_KEY, String(Date.now()))
}

export function markTabSignedIn() {
  storageSet(TAB_KEY, "1")
  touchActivity()
}

export function hasTabSession() {
  return storageGet(TAB_KEY) === "1"
}

export function clearTabSession() {
  try {
    window.sessionStorage.removeItem(TAB_KEY)
    window.sessionStorage.removeItem(ACTIVITY_KEY)
  } catch {
    // Nothing to clear.
  }
}

export function idleForMs() {
  const last = Number(storageGet(ACTIVITY_KEY))
  if (!Number.isFinite(last) || last <= 0) {
    touchActivity()
    return 0
  }
  return Date.now() - last
}

/** Keep the session alive while work is in flight (e.g. a call is being recorded or uploaded). */
export function useHoldSession(active: boolean) {
  useEffect(() => {
    if (!active) return
    holdCount += 1
    return () => {
      holdCount = Math.max(0, holdCount - 1)
      touchActivity()
    }
  }, [active])
}
