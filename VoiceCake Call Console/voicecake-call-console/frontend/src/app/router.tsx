import { Navigate, Route, BrowserRouter, Routes } from "react-router-dom"

import { MigrationReadyPage } from "@/features/migration/migration-ready-page"

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/migration" element={<MigrationReadyPage />} />
        <Route path="*" element={<Navigate to="/migration" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
