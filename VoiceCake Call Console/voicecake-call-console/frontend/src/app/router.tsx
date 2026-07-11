import { Navigate, Route, BrowserRouter, Routes } from "react-router-dom"

import { AppShell } from "@/components/product/app-shell"
import { LoginPage } from "@/features/auth/login-page"
import { ProtectedRoute, RequireRole } from "@/features/auth/auth"
import { CampaignsPage } from "@/features/campaigns/campaigns-page"
import { ConsolePage } from "@/features/console/console-page"
import { LeadsPage } from "@/features/leads/leads-page"
import { LogsPage } from "@/features/logs/logs-page"
import { MigrationReadyPage } from "@/features/migration/migration-ready-page"
import { KpisPage } from "@/features/kpis/kpis-page"
import { RecordingsPage } from "@/features/recordings/recordings-page"
import { UsersPage } from "@/features/users/users-page"

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<ConsolePage />} />
            <Route path="/migration" element={<MigrationReadyPage />} />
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
