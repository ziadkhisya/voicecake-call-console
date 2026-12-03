import { Suspense, useEffect, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { AudioLines, ChartLine, Contact, Download, FileText, LogOut, Megaphone, Menu, Moon, PanelLeft, Phone, RefreshCw, Sun, UserCog } from "lucide-react"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"

import { clearTabSession } from "@/features/auth/tab-session"
import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest, type Role } from "@/lib/api"

const ALL: Role[] = ["owner", "director", "manager", "setter"]
const NAV = [
  ["Calling", [["Console", "/", Phone, ALL], ["Leads", "/leads", Contact, ["owner", "director", "manager"]], ["Campaigns", "/campaigns", Megaphone, ["owner", "manager"]]]],
  ["Review", [["KPIs", "/kpis", ChartLine, ALL], ["Recordings", "/recordings", AudioLines, ALL], ["Logs", "/logs", FileText, ALL]]],
  ["Tools", [["Sync", "/?tool=sync", RefreshCw, ["owner", "manager"]], ["Export", "/?tool=export", Download, ["owner", "manager"]]]],
  ["Administration", [["Users", "/users", UserCog, ["owner"]]]],
] as const

// Small localStorage-backed state; storage can be blocked in locked-down browsers.
function useStored(key: string, fallback: string) {
  const [value, setValue] = useState(() => { try { return localStorage.getItem(key) || fallback } catch { return fallback } })
  useEffect(() => { try { localStorage.setItem(key, value) } catch { /* ignore */ } }, [key, value])
  return [value, setValue] as const
}

export function AppShell() {
  const user = useCurrentUser().data!
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [theme, setTheme] = useStored("voicecake.theme", "light")
  const [collapsed, setCollapsed] = useStored("voicecake.sidebar", window.matchMedia("(min-width: 1280px)").matches ? "open" : "closed")
  const [mobileOpen, setMobileOpen] = useState(false)
  const name = user.displayName || user.username || "VoiceCake user"
  const dark = theme === "dark"

  useEffect(() => { document.documentElement.dataset.vcTheme = theme; document.documentElement.classList.toggle("dark", dark) }, [theme, dark])
  const logout = async () => {
    clearTabSession()
    try { await apiRequest("/api/logout", { method: "POST" }) } finally { queryClient.removeQueries({ queryKey: currentUserQueryKey }); navigate("/login", { replace: true }) }
  }
  const active = (href: string) => href.includes("?") ? pathname + search === href : pathname === href && !search.startsWith("?tool=")

  return <div className="vc-body">
    <div className={`shell${collapsed === "closed" ? " collapsed" : ""}${mobileOpen ? " mobile-open" : ""}`}>
      <aside className="side">
        <header className="side-head">
          <span className="brand"><span className="brand-mark" aria-hidden="true">VC</span><strong>VoiceCake</strong></span>
          <button className="side-link toggle" type="button" title={collapsed === "closed" ? "Expand sidebar" : "Collapse sidebar"} aria-label="Toggle sidebar" onClick={() => mobileOpen ? setMobileOpen(false) : setCollapsed(collapsed === "closed" ? "open" : "closed")}><PanelLeft /></button>
        </header>
        <nav aria-label="Main navigation">{NAV.map(([group, items]) => {
          const shown = items.filter(([, , , roles]) => (roles as readonly Role[]).includes(user.role))
          return shown.length ? <div className="side-group" key={group}><span>{group}</span>{shown.map(([label, href, Icon]) =>
            <Link key={href} to={href} title={label} className={`side-link${active(href) ? " active" : ""}`} onClick={() => setMobileOpen(false)}><Icon aria-hidden="true" /><span>{label}</span></Link>)}</div> : null
        })}</nav>
        <footer className="side-foot">
          <div className="side-user"><span className="avatar" aria-hidden="true">{name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div><strong>{name}</strong><small>{user.role}</small></div></div>
          <button className="side-link" type="button" title="Appearance" aria-pressed={dark} onClick={() => setTheme(dark ? "light" : "dark")}>{dark ? <Sun /> : <Moon />}<span>Appearance</span><small>{dark ? "Dark" : "Light"}</small></button>
          <button className="side-link" type="button" title="Sign out" aria-label={`Sign out ${name}`} onClick={() => void logout()}><LogOut /><span>Sign out</span></button>
        </footer>
      </aside>
      <main className="vc-main" onClickCapture={(event) => { if (mobileOpen) { event.stopPropagation(); event.preventDefault(); setMobileOpen(false) } }}>
        <div className="mobile-bar"><button className="side-link toggle" type="button" aria-label="Open menu" onClick={() => setMobileOpen(true)}><Menu /></button><strong>VoiceCake</strong></div>
        <Suspense fallback={null}><Outlet /></Suspense>
      </main>
    </div>
  </div>
}
