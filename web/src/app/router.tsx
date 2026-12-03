import { lazy, useEffect } from "react"
import { Navigate, Route, BrowserRouter, Routes } from "react-router-dom"

import { AppShell } from "@/components/product/app-shell"
import { LoginPage } from "@/features/auth/login-page"
import { ProtectedRoute, RequireRole } from "@/features/auth/auth"

// Each page is its own chunk, so the first load only downloads the shell and the current page.
const pageLoaders = {
  campaigns: () => import("@/features/campaigns/campaigns-page").then((m) => ({ default: m.CampaignsPage })),
  console: () => import("@/features/console/console-page").then((m) => ({ default: m.ConsolePage })),
  leads: () => import("@/features/leads/leads-page").then((m) => ({ default: m.LeadsPage })),
  logs: () => import("@/features/logs/logs-page").then((m) => ({ default: m.LogsPage })),
  kpis: () => import("@/features/kpis/kpis-page").then((m) => ({ default: m.KpisPage })),
  recordings: () => import("@/features/recordings/recordings-page").then((m) => ({ default: m.RecordingsPage })),
  users: () => import("@/features/users/users-page").then((m) => ({ default: m.UsersPage })),
}

const CampaignsPage = lazy(pageLoaders.campaigns)
const ConsolePage = lazy(pageLoaders.console)
const LeadsPage = lazy(pageLoaders.leads)
const LogsPage = lazy(pageLoaders.logs)
const KpisPage = lazy(pageLoaders.kpis)
const RecordingsPage = lazy(pageLoaders.recordings)
const UsersPage = lazy(pageLoaders.users)

// Fetch the other pages once the browser is idle, so switching pages never waits on the network.
function usePrefetchPages() {
  useEffect(() => {
    const prefetch = () => Object.values(pageLoaders).forEach((load) => void load().catch(() => {}))
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(prefetch, { timeout: 2000 })
      return () => window.cancelIdleCallback(id)
    }
    const id = setTimeout(prefetch, 300)
    return () => clearTimeout(id)
  }, [])
}

export function AppRouter() {
  usePrefetchPages()
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<ConsolePage />} />
            <Route element={<RequireRole roles={["owner", "manager"]} />}>
              <Route path="/campaigns" element={<CampaignsPage />} />
            </Route>
            <Route path="/kpis" element={<KpisPage />} />
            <Route element={<RequireRole roles={["owner", "director", "manager"]} />}>
              <Route path="/leads" element={<LeadsPage />} />
            </Route>
            <Route path="/logs" element={<LogsPage />} />
            <Route path="/recordings" element={<RecordingsPage />} />
            <Route element={<RequireRole roles={["owner"]} />}>
              <Route path="/users" element={<UsersPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
