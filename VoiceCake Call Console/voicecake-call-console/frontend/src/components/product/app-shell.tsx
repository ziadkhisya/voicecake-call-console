import { useEffect, useState } from "react"
import type { CSSProperties } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  RiContactsLine,
  RiDownload2Line,
  RiFileList3Line,
  RiLineChartLine,
  RiLogoutBoxRLine,
  RiMegaphoneLine,
  RiMoonClearLine,
  RiPhoneLine,
  RiRefreshLine,
  RiSunLine,
  RiUserSettingsLine,
  RiVoiceprintLine,
} from "@remixicon/react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { clearTabSession } from "@/features/auth/tab-session"
import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

const THEME_KEY = "voicecake.theme"

const navGroups = [
  {
    label: "Calling",
    items: [
      { label: "Console", href: "/", icon: RiPhoneLine, roles: ["owner", "director", "manager", "setter"] },
      { label: "Leads", href: "/leads", icon: RiContactsLine, roles: ["owner", "director", "manager"] },
      { label: "Campaigns", href: "/campaigns", icon: RiMegaphoneLine, roles: ["owner", "manager"] },
    ],
  },
  {
    label: "Review",
    items: [
      { label: "KPIs", href: "/kpis", icon: RiLineChartLine, roles: ["owner", "director", "manager", "setter"] },
      { label: "Recordings", href: "/recordings", icon: RiVoiceprintLine, roles: ["owner", "director", "manager", "setter"] },
      { label: "Logs", href: "/logs", icon: RiFileList3Line, roles: ["owner", "director", "manager", "setter"] },
    ],
  },
  {
    label: "Tools",
    items: [
      { label: "Sync", href: "/?tool=sync", icon: RiRefreshLine, roles: ["owner", "manager"] },
      { label: "Export", href: "/?tool=export", icon: RiDownload2Line, roles: ["owner", "manager"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Users", href: "/users", icon: RiUserSettingsLine, roles: ["owner"] },
    ],
  },
] as const

function storedTheme() {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
}

function defaultSidebarOpen() {
  const saved = document.cookie.match(/(?:^|; )sidebar_state=(true|false)(?:;|$)/)?.[1]
  return saved ? saved === "true" : window.matchMedia("(min-width: 1280px)").matches
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "VC"
}

function SidebarToggle() {
  const { isMobile, openMobile, state } = useSidebar()
  const expanded = isMobile ? openMobile : state === "expanded"
  const label = expanded ? "Collapse sidebar" : "Expand sidebar"

  return (
    <Tooltip>
      <TooltipTrigger render={<SidebarTrigger aria-label={label} />} />
      <TooltipPopup side="right">{label}</TooltipPopup>
    </Tooltip>
  )
}

function AppNavigation({ role }: { role: string }) {
  const location = useLocation()
  const { isMobile, setOpenMobile } = useSidebar()

  const groups = navGroups
    .map((group) => ({ ...group, items: group.items.filter((item) => item.roles.some((itemRole) => itemRole === role)) }))
    .filter((group) => group.items.length > 0)

  return groups.map((group) => (
    <SidebarGroup className="vc-app-nav-group" key={group.label}>
      <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {group.items.map(({ label, href, icon: Icon }) => {
            const isTool = href.includes("?tool=")
            const isActive = isTool
              ? `${location.pathname}${location.search}` === href
              : location.pathname === href && !(href === "/" && location.search.startsWith("?tool="))
            return <SidebarMenuItem key={href}>
              <SidebarMenuButton
                className="vc-app-nav-item"
                isActive={isActive}
                render={(
                  <NavLink
                    aria-label={label}
                    end={href === "/"}
                    onClick={() => isMobile && setOpenMobile(false)}
                    to={href}
                  />
                )}
                tooltip={label}
              >
                <Icon aria-hidden="true" className="size-[19px]!" />
                <span>{label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  ))
}

export function AppShell() {
  const currentUser = useCurrentUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [theme, setTheme] = useState(storedTheme)
  const user = currentUser.data!
  const displayName = user.displayName || user.username || "VoiceCake user"

  useEffect(() => {
    document.documentElement.dataset.vcTheme = theme
    document.documentElement.classList.toggle("dark", theme === "dark")
    try {
      window.localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Storage can be unavailable in locked-down browser contexts.
    }
  }, [theme])

  async function logout() {
    clearTabSession()
    try {
      await apiRequest<{ ok: boolean }>("/api/logout", { method: "POST" })
    } finally {
      queryClient.removeQueries({ queryKey: currentUserQueryKey })
      navigate("/login", { replace: true })
    }
  }

  return (
    <div className="vc-body">
      <SidebarProvider
        className="vc-app-shell"
        defaultOpen={defaultSidebarOpen()}
        style={{ "--sidebar-width": "240px", "--sidebar-width-icon": "70px" } as CSSProperties}
      >
        <TooltipProvider delay={450}>
          <Sidebar className="vc-app-sidebar" collapsible="icon">
            <SidebarHeader className="vc-app-sidebar-header">
              <div className="vc-app-brand">
                <span className="vc-app-brand-mark" aria-hidden="true">VC</span>
                <strong>VoiceCake</strong>
              </div>
              <SidebarToggle />
            </SidebarHeader>

            <SidebarContent className="vc-app-sidebar-content">
              <nav aria-label="Main navigation">
                <AppNavigation role={user.role} />
              </nav>
            </SidebarContent>

            <SidebarFooter className="vc-app-sidebar-footer">
              <div className="vc-sidebar-user">
                <Avatar className="vc-sidebar-avatar">
                  <AvatarFallback>{initials(displayName)}</AvatarFallback>
                </Avatar>
                <span className="vc-sidebar-user-copy">
                  <strong>{displayName}</strong>
                  <small>{user.role}</small>
                </span>
              </div>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    aria-label={theme === "dark" ? "Use light mode" : "Use dark mode"}
                    aria-pressed={theme === "dark"}
                    className="vc-app-footer-action"
                    onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}
                    tooltip={theme === "dark" ? "Use light mode" : "Use dark mode"}
                    type="button"
                  >
                    {theme === "dark" ? <RiSunLine aria-hidden="true" /> : <RiMoonClearLine aria-hidden="true" />}
                    <span>Appearance</span>
                    <small>{theme === "dark" ? "Dark" : "Light"}</small>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    aria-label={`Sign out ${displayName}`}
                    className="vc-app-footer-action"
                    onClick={logout}
                    tooltip="Sign out"
                    type="button"
                  >
                    <RiLogoutBoxRLine aria-hidden="true" />
                    <span>Sign out</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarFooter>
            <SidebarRail />
          </Sidebar>

          <SidebarInset className="vc-main">
            <div className="vc-mobile-shell-bar md:hidden">
              <SidebarToggle />
              <span>VoiceCake</span>
            </div>
            <Outlet />
          </SidebarInset>
        </TooltipProvider>
      </SidebarProvider>
    </div>
  )
}
