import { useMemo, useState, type FormEvent } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, KeyRound, LockKeyhole, Pencil, Plus, Search, X } from "lucide-react"
import { Dialog } from "@base-ui/react/dialog"

import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest, type Role, type SessionUser } from "@/lib/api"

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
    <div className="vc-users-shell">
      <header className="topbar vc-users-topbar">
        <div className="brand">
          <div><span className="brand-kicker">Team hierarchy</span><h1>Internal accounts</h1><p>Manage access and reporting lines across your team.</p></div>
        </div>
        <div className="top-actions"><a className="ghost-link" href="http://127.0.0.1:8765/">Open Console</a></div>
      </header>

      <section className="vc-users-card vc-users-management">
        <div className="vc-users-toolbar">
          <label className="vc-users-search">
            <span className="vc-sr-only">Search users</span><Search aria-hidden="true" />
            <input type="search" autoComplete="off" placeholder="Search users" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="vc-filter-control"><span className="vc-sr-only">Filter by role</span>
            <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
              <option value="">Role</option>{roles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
            </select>
          </label>
          <label className="vc-filter-control"><span className="vc-sr-only">Filter by status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">Status</option><option value="active">Active</option><option value="disabled">Disabled</option>
            </select>
          </label>
          <button className="primary-btn vc-users-add" type="button" onClick={() => openUserDialog()}><Plus aria-hidden="true" />Add user</button>
        </div>
        {error || loadingError ? <p className="vc-form-error" role="alert">{error || loadingError}</p> : null}
        <div className="vc-users-table-wrap">
          <table className="vc-users-table">
            <thead><tr><th scope="col">User</th><th className="vc-col-username" scope="col">Username</th><th scope="col">Role</th><th className="vc-col-reports" scope="col">Reports to</th><th className="vc-col-label" scope="col">Test label</th><th scope="col">Status</th><th scope="col"><span className="vc-sr-only">Actions</span></th></tr></thead>
            <tbody>{filteredUsers.map((user) => {
              const legacy = !user.username
              const name = user.displayName || user.email || user.username || "External identity"
              return (
                <tr key={user.id || user.email}>
                  <td><div className="vc-user-identity"><span className="vc-user-avatar">{initials(user)}</span><div><strong>{name}</strong><span className="vc-user-meta">{user.username ? `@${user.username}` : "External identity"}</span></div></div></td>
                  <td className="vc-col-username">{legacy ? "Unavailable" : user.username}</td>
                  <td>{roleLabel(user.role)}</td>
                  <td className="vc-col-reports">{supervisorName(user)}</td>
                  <td className="vc-col-label">{user.email || "—"}</td>
                  <td><span className={`vc-status-chip ${user.status}`}>{roleLabel(user.status)}</span></td>
                  <td><div className="vc-user-actions">
                    <button className="vc-user-action" type="button" aria-label={`Edit ${name}`} title={`Edit ${name}`} disabled={legacy} onClick={() => openUserDialog(user)}><Pencil /></button>
                    <button className="vc-user-action" type="button" aria-label={`Reset password for ${name}`} title={`Reset password for ${name}`} disabled={legacy || pendingAction === `reset:${user.id}`} onClick={() => resetPassword(user)}><KeyRound /></button>
                    <label className="vc-user-switch"><input type="checkbox" checked={user.status === "active"} disabled={legacy || pendingAction === `status:${user.id}`} aria-label={`${user.status === "active" ? "Disable" : "Enable"} ${name}`} onChange={(event) => toggleStatus(user, event.target.checked)} /><span /></label>
                  </div></td>
                </tr>
              )
            })}</tbody>
          </table>
          {!usersQuery.isPending && !filteredUsers.length ? <div className="vc-users-empty"><strong>No users found</strong><span>Adjust search or filters.</span></div> : null}
        </div>
        <div className="vc-users-footer"><p className="vc-users-status" aria-live="polite">{statusText}</p></div>
      </section>

      <Dialog.Root open={dialogOpen} onOpenChange={setDialogOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="vc-dialog-overlay" />
          <Dialog.Popup className="vc-users-dialog" aria-describedby="userDialogDescription">
            <form className="vc-dialog-form" onSubmit={submitUser}>
              <header className="vc-dialog-head"><div><Dialog.Title>{editing ? "Edit user" : "Add user"}</Dialog.Title><Dialog.Description id="userDialogDescription">{editing ? "Update account access and reporting." : "Create an internal account and assign access."}</Dialog.Description></div><Dialog.Close className="vc-dialog-close" type="button" aria-label="Close dialog"><X /></Dialog.Close></header>
              <div className="vc-dialog-fields">
                <label className="field"><span>Username</span><input value={draft.username} onChange={(event) => updateDraft("username", event.target.value)} autoComplete="off" autoCapitalize="none" placeholder="setter4" required /></label>
                <label className="field"><span>Display name</span><input value={draft.displayName} onChange={(event) => updateDraft("displayName", event.target.value)} autoComplete="off" placeholder="VoiceCake Setter 4" /></label>
                <label className="field"><span>Role</span><select value={draft.role} disabled={Boolean(editing && !(actor.role === "owner" && editing.role !== "owner"))} onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as Role, supervisorUserId: "" }))}>{dialogRoles.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}</select></label>
                {editing ? <label className="field"><span>Status</span><select value={draft.status} onChange={(event) => updateDraft("status", event.target.value as UserDraft["status"])}><option value="active">Active</option><option value="disabled">Disabled</option></select></label> : null}
                {supervisorChoices.length && !(actor.role === "manager" && draft.role === "setter") ? <label className="field"><span>Reports to</span><select value={draft.supervisorUserId} required={draft.role === "setter"} onChange={(event) => updateDraft("supervisorUserId", event.target.value)}>{supervisorChoices.map((option) => <option key={option.value || "direct"} value={option.value}>{option.label}</option>)}</select></label> : null}
                <label className="field vc-dialog-wide"><span>Test label <em>Optional</em></span><input value={draft.email} onChange={(event) => updateDraft("email", event.target.value)} autoComplete="off" placeholder="setter4@voicecake.test" /></label>
              </div>
              <div className="vc-dialog-note"><LockKeyhole aria-hidden="true" />Password is generated server-side and shown once.</div>
              {dialogError ? <p className="vc-form-error" role="alert">{dialogError}</p> : null}
              <footer className="vc-dialog-actions"><button className="secondary-btn" type="button" onClick={() => setDialogOpen(false)}>Cancel</button><button className="primary-btn" type="submit" disabled={submitting}>{submitting ? "Saving…" : editing ? "Save changes" : "Create user"}</button></footer>
            </form>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={passwordOpen} onOpenChange={(open) => { setPasswordOpen(open); if (!open) setPassword("") }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="vc-dialog-overlay" />
          <Dialog.Popup className="vc-users-dialog vc-password-dialog" aria-describedby="passwordDialogDescription">
            <section className="vc-dialog-form">
              <header className="vc-dialog-head"><div className="vc-password-title"><span aria-hidden="true"><Check /></span><div><Dialog.Title>{passwordMode === "reset" ? "Password reset" : "User created"}</Dialog.Title><Dialog.Description id="passwordDialogDescription">{passwordMode === "reset" ? `${passwordUser?.displayName || passwordUser?.username}'s new password is ready.` : `${passwordUser?.displayName || passwordUser?.username} can now sign in with this one-time password.`}</Dialog.Description></div></div><Dialog.Close className="vc-dialog-close" type="button" aria-label="Close dialog"><X /></Dialog.Close></header>
              {passwordUser ? <div className="vc-password-account"><span className="vc-user-avatar">{initials(passwordUser)}</span><div><strong>{passwordUser.displayName || passwordUser.username}</strong><span>@{passwordUser.username}</span></div><span className="vc-role-chip">{roleLabel(passwordUser.role)}</span></div> : null}
              <div className="vc-password-block"><span>One-time password</span><div><code>{password}</code><button className="secondary-btn" type="button" onClick={copyPassword}>{copyLabel}</button></div></div>
              <div className="vc-dialog-note"><LockKeyhole aria-hidden="true" />This password is shown once. Store it securely before closing.</div>
              <footer className="vc-dialog-actions"><button className="primary-btn" type="button" onClick={() => setPasswordOpen(false)}>Done</button></footer>
            </section>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
