import { Navigate, Outlet, useLocation } from "react-router-dom"

import { RouteStatus } from "@/components/product/route-status"
import { hasTabSession } from "@/features/auth/tab-session"
import { IdleSignOut, TabSessionReset } from "@/features/auth/tab-session-guard"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { ApiError, type Role } from "@/lib/api"

export function ProtectedRoute() {
  const location = useLocation()
  const currentUser = useCurrentUser()

  if (currentUser.isPending) return <RouteStatus>Loading VoiceCake…</RouteStatus>
  if (currentUser.error instanceof ApiError && [401, 403].includes(currentUser.error.status)) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  if (currentUser.isError || !currentUser.data) {
    return <RouteStatus error>{currentUser.error?.message || "Unable to load account."}</RouteStatus>
  }
  if (!hasTabSession()) return <TabSessionReset />
  return (
    <>
      <IdleSignOut />
      <Outlet />
    </>
  )
}

export function RequireRole({ roles }: { roles: Role[] }) {
  const currentUser = useCurrentUser()
  if (!currentUser.data || roles.includes(currentUser.data.role)) return <Outlet />
  return (
    <section className="vc-role-notice" data-vc-access-denied>
      <h1>This page is not part of your workspace</h1>
      <p>Use an available navigation item, or ask an owner if your account needs different access.</p>
    </section>
  )
}
