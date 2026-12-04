import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"

import { RouteStatus } from "@/components/product/route-status"
import { clearTabSession, IDLE_LIMIT_MS, idleForMs, isSessionHeld, touchActivity } from "@/features/auth/tab-session"
import { apiRequest } from "@/lib/api"

const ACTIVITY_WRITE_THROTTLE_MS = 5_000
const IDLE_CHECK_INTERVAL_MS = 15_000
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const

function useSignOut() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return async (reason?: "idle") => {
    clearTabSession()
    try {
      await apiRequest<{ ok: boolean }>("/api/logout", { method: "POST" })
    } catch {
      // Still leave the app; the server session also expires on its own.
    } finally {
      queryClient.clear()
      navigate(reason ? `/login?reason=${reason}` : "/login", { replace: true })
    }
  }
}

/** Rendered when the server still knows this browser but this tab never logged in. */
export function TabSessionReset() {
  const signOut = useSignOut()
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void signOut()
  }, [signOut])
  return <RouteStatus>Signing in again…</RouteStatus>
}

/** Signs the tab out after IDLE_LIMIT_MS without mouse, keyboard, touch or scroll input. */
export function IdleSignOut() {
  const signOut = useSignOut()
  const signOutRef = useRef(signOut)
  signOutRef.current = signOut

  useEffect(() => {
    let lastWrite = 0
    let signingOut = false
    const onActivity = () => {
      const now = Date.now()
      if (now - lastWrite < ACTIVITY_WRITE_THROTTLE_MS) return
      lastWrite = now
      touchActivity()
    }
    const check = () => {
      if (signingOut) return
      if (isSessionHeld()) {
        touchActivity()
        return
      }
      if (idleForMs() >= IDLE_LIMIT_MS) {
        signingOut = true
        void signOutRef.current("idle")
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "visible") check()
    }

    check()
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, onActivity, { passive: true }))
    document.addEventListener("visibilitychange", onVisibility)
    const timer = window.setInterval(check, IDLE_CHECK_INTERVAL_MS)
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, onActivity))
      document.removeEventListener("visibilitychange", onVisibility)
      window.clearInterval(timer)
    }
  }, [])

  return null
}
