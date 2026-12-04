import type * as React from "react"
import { useMemo, useState, type FormEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, KeyRound, LockKeyhole, Pencil, Plus, Search } from "lucide-react"

import { EmptyState, Eyebrow, LabeledField, Page, PageHeader, Panel, Pill } from "@/components/product/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { Switch } from "@/components/ui/switch"

import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest, type Role, type SessionUser } from "@/lib/api"
import { cn } from "@/lib/utils"

type User = Omit<SessionUser, "capabilities"> & {
  supervisorUserId?: string
}

type UsersResponse = {
  users?: User[]
  managers?: User[]
  manageableRoles?: Role[]
}

type UserResponse = {
  ok: boolean
  user: User
  oneTimePassword?: string
}

type UserDraft = {
  username: string
  displayName: string
  role: Role
  status: "active" | "disabled"
  supervisorUserId: string
  email: string
}

const roles: Role[] = ["owner", "director", "manager", "setter"]
const blankDraft: UserDraft = {
  username: "",
  displayName: "",
  role: "setter",
  status: "active",
  supervisorUserId: "",
  email: "",
}

function roleLabel(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1) : ""
}

function initials(user: Pick<User, "displayName" | "username">) {
  return String(user.displayName || user.username || "User")
    .trim().split(/\s+/).filter(Boolean).slice(0, 3).map((part) => part[0]).join("").toUpperCase()
}

function accountPayload(user: User, overrides: Partial<UserDraft> = {}) {
  return {
    action: "update",
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    email: user.email,
    supervisorUserId: user.supervisorUserId || "",
    ...overrides,
  }
}

export function UsersPage() {
  const actor = useCurrentUser().data!
  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: () => apiRequest<UsersResponse>("/api/users"),
  })
  const [search, setSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [error, setError] = useState("")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [draft, setDraft] = useState<UserDraft>(blankDraft)
  const [dialogError, setDialogError] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [pendingAction, setPendingAction] = useState("")
  const [password, setPassword] = useState("")
  const [passwordUser, setPasswordUser] = useState<User | null>(null)
  const [passwordMode, setPasswordMode] = useState<"create" | "reset">("create")
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [copyLabel, setCopyLabel] = useState("Copy password")

  const users = usersQuery.data?.users || []
  const managers = usersQuery.data?.managers || []
  const directors = users.filter((user) => user.role === "director" && user.status === "active")

  function supervisorName(user: User) {
    if (!user.supervisorUserId) return user.role === "manager" ? "Owner (direct)" : "—"
    const supervisor = [...users, ...managers].find((candidate) => candidate.id === user.supervisorUserId)
    return supervisor?.displayName || supervisor?.username || "Assigned supervisor"
  }

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return users.filter((user) => {
      const haystack = [user.displayName, user.username, user.email, user.role, supervisorName(user)].join(" ").toLowerCase()
      return (!query || haystack.includes(query))
        && (!roleFilter || user.role === roleFilter)
        && (!statusFilter || user.status === statusFilter)
    })
    // supervisorName only reads current query data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, managers, search, roleFilter, statusFilter])

  function supervisorOptions(role: Role) {
    if (role === "manager") {
      return [
        { value: "", label: "Owner (direct)" },
        ...directors.map((user) => ({ value: user.id, label: user.displayName || user.username })),
      ]
    }
    if (role === "setter") {
      if (actor.role === "manager") return [{ value: actor.id, label: "Manager (you)" }]
      return managers.map((user) => ({ value: user.id, label: user.displayName || user.username }))
    }
    return []
  }

  function updateDraft<K extends keyof UserDraft>(key: K, value: UserDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function openUserDialog(user: User | null = null) {
    setEditing(user)
    setDialogError("")
    setDraft(user ? {
      username: user.username || "",
      displayName: user.displayName || "",
      role: user.role,
      status: user.status,
      supervisorUserId: user.supervisorUserId || "",
      email: user.email || "",
    } : blankDraft)
    setDialogOpen(true)
  }

  function showPassword(nextPassword: string, user: User, mode: "create" | "reset") {
    setPassword(nextPassword)
    setPasswordUser(user)
    setPasswordMode(mode)
    setCopyLabel("Copy password")
    setPasswordOpen(true)
  }

  async function reloadUsers() {
    await usersQuery.refetch()
  }

  async function updateUser(user: User, overrides: Partial<UserDraft>) {
    await apiRequest<UserResponse>("/api/users", {
      method: "POST",
      body: JSON.stringify(accountPayload(user, overrides)),
    })
    await reloadUsers()
  }

  async function submitUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setDialogError("")
    setSubmitting(true)
    try {
      if (editing) {
        await apiRequest<UserResponse>("/api/users", {
          method: "POST",
          body: JSON.stringify(accountPayload(editing, draft)),
        })
        setDialogOpen(false)
        await reloadUsers()
      } else {
        const response = await apiRequest<UserResponse>("/api/users", {
          method: "POST",
          body: JSON.stringify({ action: "create", ...draft, status: undefined }),
        })
        setDialogOpen(false)
        await reloadUsers()
        showPassword(response.oneTimePassword || "", response.user || draft as User, "create")
      }
    } catch (requestError) {
      setDialogError(requestError instanceof Error ? requestError.message : "Unable to save user.")
    } finally {
      setSubmitting(false)
    }
  }

  async function resetPassword(user: User) {
    if (!window.confirm(`Reset password for ${user.displayName || user.username}? The current password will stop working.`)) return
    setError("")
    setPendingAction(`reset:${user.id}`)
    try {
      const response = await apiRequest<UserResponse>("/api/users", {
        method: "POST",
        body: JSON.stringify({ action: "reset", id: user.id }),
      })
      showPassword(response.oneTimePassword || "", response.user || user, "reset")
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to reset password.")
    } finally {
      setPendingAction("")
    }
  }

  async function toggleStatus(user: User, checked: boolean) {
    const status = checked ? "active" : "disabled"
    if (status === "disabled" && !window.confirm(`Disable ${user.displayName || user.username}? They will lose access immediately.`)) return
    setError("")
    setPendingAction(`status:${user.id}`)
    try {
      await updateUser(user, { status })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update user.")
    } finally {
      setPendingAction("")
    }
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password)
      setCopyLabel("Copied")
    } catch {
      setCopyLabel("Copy unavailable")
    }
  }

  const createRoles = usersQuery.data?.manageableRoles?.length
    ? usersQuery.data.manageableRoles
    : (actor.role === "owner" ? ["director", "manager", "setter"] as Role[] : ["setter"] as Role[])
  const dialogRoles = editing ? roles : createRoles
  const supervisorChoices = supervisorOptions(draft.role)
  const loadingError = usersQuery.error instanceof Error ? usersQuery.error.message : ""
  const statusText = usersQuery.isPending
    ? "Loading accounts…"
    : filteredUsers.length === users.length
      ? `${users.length} user${users.length === 1 ? "" : "s"}`
      : `${filteredUsers.length} of ${users.length} users`

  return (
    <Page>
      <PageHeader
        kicker="Team hierarchy"
        title="Internal accounts"
        status={<span className="font-sans text-[13px]">Manage access and reporting lines across your team.</span>}
        actions={<Button variant="outline" render={<a href="/" />}>Open Console</Button>}
      />

      <Panel aria-label="Users" className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2.5 border-b px-4 py-3.5">
          <label className="relative min-w-0 flex-[1_1_260px] sm:max-w-[360px]">
            <span className="sr-only">Search users</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="[&_input]:ps-8.5" autoComplete="off" placeholder="Search users" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <NativeSelect className="w-[140px]" aria-label="Filter by role" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
            <option value="">Role</option>{roles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
          </NativeSelect>
          <NativeSelect className="w-[140px]" aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">Status</option><option value="active">Active</option><option value="disabled">Disabled</option>
          </NativeSelect>
          <Button className="ms-auto" type="button" onClick={() => openUserDialog()}><Plus aria-hidden="true" />Add user</Button>
        </div>
        {error || loadingError ? <div className="border-b px-4 py-3"><Alert variant="error"><AlertDescription role="alert">{error || loadingError}</AlertDescription></Alert></div> : null}
        {/* relative: keeps the visually hidden "Actions" header inside the scroll area on phones */}
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr>
                {[["User", ""], ["Username", "max-md:hidden"], ["Role", ""], ["Reports to", ""], ["Test label", "max-xl:hidden"], ["Status", ""]].map(([label, className]) => <th key={label} scope="col" className={cn("whitespace-nowrap px-4 py-2.5 text-left font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground", className)}>{label}</th>)}
                <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.map((user) => {
                const legacy = !user.username
                const name = user.displayName || user.email || user.username || "External identity"
                const cell = "border-t px-4 py-2.5 align-middle"
                return (
                  <tr key={user.id || user.email} className="transition-colors hover:bg-muted/50">
                    <td className={cell}>
                      <div className="flex items-center gap-2.5">
                        <Avatar initials={initials(user)} />
                        <div className="min-w-0"><strong className="block truncate font-semibold">{name}</strong><span className="block text-xs text-muted-foreground">{user.username ? `@${user.username}` : "External identity"}</span></div>
                      </div>
                    </td>
                    <td className={cn(cell, "font-mono text-xs text-muted-foreground max-md:hidden")}>{legacy ? "Unavailable" : user.username}</td>
                    <td className={cell}>{roleLabel(user.role)}</td>
                    <td className={cell}>{supervisorName(user)}</td>
                    <td className={cn(cell, "font-mono text-xs text-muted-foreground max-xl:hidden")}>{user.email || "—"}</td>
                    <td className={cell}><Pill tone={user.status === "active" ? "success" : "neutral"}>{roleLabel(user.status)}</Pill></td>
                    <td className={cell}>
                      <div className="flex items-center justify-end gap-1">
                        <Button size="icon-sm" variant="ghost" type="button" aria-label={`Edit ${name}`} title={`Edit ${name}`} disabled={legacy} onClick={() => openUserDialog(user)}><Pencil /></Button>
                        <Button size="icon-sm" variant="ghost" type="button" aria-label={`Reset password for ${name}`} title={`Reset password for ${name}`} disabled={legacy || pendingAction === `reset:${user.id}`} onClick={() => resetPassword(user)}><KeyRound /></Button>
                        <Switch className="ms-1.5" checked={user.status === "active"} disabled={legacy || pendingAction === `status:${user.id}`} aria-label={`${user.status === "active" ? "Disable" : "Enable"} ${name}`} onCheckedChange={(checked) => toggleStatus(user, checked)} />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!usersQuery.isPending && !filteredUsers.length ? <EmptyState title="No users found" className="border-t">Adjust search or filters.</EmptyState> : null}
        </div>
        <div className="border-t px-4 py-3"><p className="font-mono text-xs text-muted-foreground" aria-live="polite">{statusText}</p></div>
      </Panel>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogPopup aria-describedby="userDialogDescription" className="max-w-[520px]">
          <form onSubmit={submitUser}>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit user" : "Add user"}</DialogTitle>
              <DialogDescription id="userDialogDescription">{editing ? "Update account access and reporting." : "Create an internal account and assign access."}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3 pb-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <LabeledField label="Username"><Input value={draft.username} onChange={(event) => updateDraft("username", event.target.value)} autoComplete="off" autoCapitalize="none" placeholder="setter4" required /></LabeledField>
                <LabeledField label="Display name"><Input value={draft.displayName} onChange={(event) => updateDraft("displayName", event.target.value)} autoComplete="off" placeholder="VoiceCake Setter 4" /></LabeledField>
                <LabeledField label="Role"><NativeSelect value={draft.role} disabled={Boolean(editing && !(actor.role === "owner" && editing.role !== "owner"))} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as Role, supervisorUserId: "" }))}>{dialogRoles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}</NativeSelect></LabeledField>
                {editing ? <LabeledField label="Status"><NativeSelect value={draft.status} onChange={(event) => updateDraft("status", event.target.value as UserDraft["status"])}><option value="active">Active</option><option value="disabled">Disabled</option></NativeSelect></LabeledField> : null}
                {supervisorChoices.length && !(actor.role === "manager" && draft.role === "setter") ? <LabeledField label="Reports to"><NativeSelect value={draft.supervisorUserId} required={draft.role === "setter"} onChange={(event) => updateDraft("supervisorUserId", event.target.value)}>{supervisorChoices.map((option) => <option key={option.value || "direct"} value={option.value}>{option.label}</option>)}</NativeSelect></LabeledField> : null}
                <LabeledField className="sm:col-span-2" label={<>Test label <em className="font-sans font-normal normal-case not-italic tracking-normal">Optional</em></>}><Input value={draft.email} onChange={(event) => updateDraft("email", event.target.value)} autoComplete="off" placeholder="setter4@voicecake.test" /></LabeledField>
              </div>
              <Note>Password is generated server-side and shown once.</Note>
              {dialogError ? <Alert variant="error"><AlertDescription role="alert">{dialogError}</AlertDescription></Alert> : null}
            </DialogBody>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>{submitting ? "Saving…" : editing ? "Save changes" : "Create user"}</Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Dialog open={passwordOpen} onOpenChange={(open) => { setPasswordOpen(open); if (!open) setPassword("") }}>
        <DialogPopup aria-describedby="passwordDialogDescription" className="max-w-[460px]">
          <DialogHeader className="flex-row items-start gap-3">
            <span aria-hidden="true" className="grid size-[34px] shrink-0 place-items-center rounded-full bg-[var(--vc-accent-soft)] text-success-foreground"><Check className="size-4" /></span>
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle>{passwordMode === "reset" ? "Password reset" : "User created"}</DialogTitle>
              <DialogDescription id="passwordDialogDescription">{passwordMode === "reset" ? `${passwordUser?.displayName || passwordUser?.username}'s new password is ready.` : `${passwordUser?.displayName || passwordUser?.username} can now sign in with this one-time password.`}</DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3.5 pb-5">
            {passwordUser ? (
              <div className="flex items-center gap-2.5 rounded-[10px] border px-3 py-2.5">
                <Avatar initials={initials(passwordUser)} />
                <div className="min-w-0 flex-1"><strong className="block truncate text-sm font-semibold">{passwordUser.displayName || passwordUser.username}</strong><span className="text-xs text-muted-foreground">@{passwordUser.username}</span></div>
                <Pill>{roleLabel(passwordUser.role)}</Pill>
              </div>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Eyebrow>One-time password</Eyebrow>
              <div className="flex gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border bg-[var(--vc-soft)] px-3 py-1.5 font-mono text-[15px] tracking-[0.04em]">{password}</code>
                <Button variant="outline" type="button" onClick={copyPassword}>{copyLabel}</Button>
              </div>
            </div>
            <Note>This password is shown once. Store it securely before closing.</Note>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => setPasswordOpen(false)}>Done</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </Page>
  )
}

function Avatar({ initials }: { initials: string }) {
  return <span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-[var(--vc-selected)] text-xs font-bold text-success-foreground" aria-hidden="true">{initials}</span>
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="flex items-center gap-2 rounded-[10px] bg-muted px-3 py-2.5 text-[13px] text-muted-foreground"><LockKeyhole aria-hidden="true" className="size-4 shrink-0" />{children}</div>
}
