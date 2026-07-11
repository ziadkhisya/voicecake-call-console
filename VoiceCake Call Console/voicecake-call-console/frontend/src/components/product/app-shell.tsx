import { useEffect, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  BarChart3,
  CalendarDays,
  FileText,
  Headphones,
  LogOut,
  Moon,
  Phone,
  Sun,
  Users,
  UsersRound,
} from "lucide-react"
import { NavLink, Outlet, useNavigate } from "react-router-dom"

import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

const THEME_KEY = "voicecake.theme"
const LEGACY_ORIGIN = "http://127.0.0.1:8765"

const navItems = [
  { label: "Console", href: "/", icon: Phone, roles: ["owner", "director", "manager", "setter"] },
  { label: "Campaigns", href: "/campaigns", icon: CalendarDays, roles: ["owner", "manager"] },
  { label: "KPIs", href: "/kpis", icon: BarChart3, roles: ["owner", "director", "manager", "setter"] },
  { label: "Leads", href: "/leads", icon: UsersRound, roles: ["owner", "director", "manager"] },
  { label: "Logs", href: "/logs", icon: FileText, roles: ["owner", "director", "manager", "setter"] },
  { label: "Recordings", href: "/recordings", icon: Headphones, roles: ["owner", "director", "manager", "setter"] },
] as const

function storedTheme() {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
}

export function AppShell() {
  const currentUser = useCurrentUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [theme, setTheme] = useState(storedTheme)
  const user = currentUser.data!
  const canManageUsers = Boolean(user.capabilities.manageUsers || user.role === "owner")

  useEffect(() => {
    document.documentElement.classList.add("vc-nav-collapsed")
    document.documentElement.dataset.vcTheme = theme
    document.documentElement.classList.toggle("dark", theme === "dark")
    try {
      window.localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Storage can be unavailable in locked-down browser contexts.
    }
  }, [theme])

  async function logout() {
    try {
      await apiRequest<{ ok: boolean }>("/api/logout", { method: "POST" })
    } finally {
      queryClient.removeQueries({ queryKey: currentUserQueryKey })
      navigate("/login", { replace: true })
    }
  }

  const visibleNav = navItems.filter((item) => (item.roles as readonly string[]).includes(user.role))

  return (
    <main className="vc-body">
      <div className="vc-shell">
        <aside className="vc-sidebar">
          <div className="vc-side-brand">
            <span className="vc-brand-mark">VC</span>
            <div><strong>VoiceCake</strong><span>Outbound ops</span></div>
          </div>
          <div className="vc-sidebar-actions">
            <button
              className="vc-icon-btn"
              type="button"
              title={theme === "dark" ? "Use light mode" : "Use dark mode"}
              aria-label={theme === "dark" ? "Use light mode" : "Use dark mode"}
              aria-pressed={theme === "dark"}
              onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
            <button
              className="vc-icon-btn"
              type="button"
              title={`Sign out ${user.displayName || user.username}`}
              aria-label={`Sign out ${user.displayName || user.username}`}
              onClick={logout}
            >
              <LogOut />
            </button>
          </div>
          <nav className="vc-nav" aria-label="Main navigation">
            <span>Main menu</span>
            {visibleNav.map(({ label, href, icon: Icon }) => {
              const content = <><span className="vc-nav-icon"><Icon /></span><span className="vc-nav-label">{label}</span></>
              return ["/leads", "/campaigns", "/kpis", "/logs", "/recordings"].includes(href)
                ? <NavLink key={href} to={href} title={label} aria-label={label} data-label={label}>{content}</NavLink>
                : <a key={href} href={`${LEGACY_ORIGIN}${href}`} title={label} aria-label={label} data-label={label}>{content}</a>
            })}
            {canManageUsers ? (
              <NavLink to="/users" title="Users" aria-label="Users" data-label="Users">
                <span className="vc-nav-icon"><Users /></span>
                <span className="vc-nav-label">Users</span>
              </NavLink>
            ) : null}
          </nav>
          <div className="vc-side-note">
            <span>{user.role === "setter" ? "Assigned work" : "Team controls"}</span>
            <strong>{user.role === "setter" ? "Setter workspace" : "Internal accounts"}</strong>
            <p>{user.role === "setter"
              ? "Call assigned leads, save outcomes, and review your own history."
              : "Create, reset, and disable accounts within your team."}</p>
          </div>
        </aside>
        <section className="vc-main">
          <Outlet />
        </section>
      </div>
    </main>
  )
}
