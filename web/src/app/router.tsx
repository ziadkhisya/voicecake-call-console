import { lazy } from "react"
import { Navigate, Route, BrowserRouter, Routes } from "react-router-dom"

import { AppShell } from "@/components/product/app-shell"
import { LoginPage } from "@/features/auth/login-page"
import { ProtectedRoute, RequireRole } from "@/features/auth/auth"
import { ConsolePage } from "@/features/console/console-page"

// Pages other than the Console download only when first opened.
const CampaignsPage = lazy(() => import("@/features/campaigns/campaigns-page").then((m) => ({ default: m.CampaignsPage })))
const KpisPage = lazy(() => import("@/features/kpis/kpis-page").then((m) => ({ default: m.KpisPage })))
const LeadsPage = lazy(() => import("@/features/leads/leads-page").then((m) => ({ default: m.LeadsPage })))
const LogsPage = lazy(() => import("@/features/logs/logs-page").then((m) => ({ default: m.LogsPage })))
const RecordingsPage = lazy(() => import("@/features/recordings/recordings-page").then((m) => ({ default: m.RecordingsPage })))
const UsersPage = lazy(() => import("@/features/users/users-page").then((m) => ({ default: m.UsersPage })))

export function AppRouter() {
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
