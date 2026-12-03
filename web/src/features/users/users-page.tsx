import { useState, type FormEvent } from "react"
import { useQuery } from "@tanstack/react-query"

import { Field, Modal, PageHead, Select, Table, type Column } from "@/components/kit"
import { useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest, type Role, type SessionUser } from "@/lib/api"
import { useFilters } from "@/lib/filters"

type User = Omit<SessionUser, "capabilities"> & { supervisorUserId?: string }
type Draft = { username: string; displayName: string; role: Role; status: "active" | "disabled"; supervisorUserId: string; email: string }
type Shown = { password: string; user: Pick<User, "displayName" | "username">; reset: boolean }

const ROLES: Role[] = ["owner", "director", "manager", "setter"]
const BLANK: Draft = { username: "", displayName: "", role: "setter", status: "active", supervisorUserId: "", email: "" }
const title = (value: string) => value ? value[0].toUpperCase() + value.slice(1) : ""
const nameOf = (user: Pick<User, "displayName" | "username"> & { email?: string }) => user.displayName || user.username || user.email || "External identity"
const save = (body: object) => apiRequest<{ user: User; oneTimePassword?: string }>("/api/users", { method: "POST", body: JSON.stringify(body) })

export function UsersPage() {
  const actor = useCurrentUser().data!
  const query = useQuery({ queryKey: ["users"], queryFn: () => apiRequest<{ users: User[]; managers?: User[]; manageableRoles?: Role[] }>("/api/users") })
  const [filters, set] = useFilters({ search: "", role: "", status: "" })
  const [editing, setEditing] = useState<User | "new" | null>(null)
  const [draft, setDraft] = useState(BLANK)
  const [shown, setShown] = useState<Shown | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState("")
  const users = query.data?.users || []
  const managers = query.data?.managers || []
  const edit = editing === "new" ? null : editing

  const supervisor = (user: User) => {
    if (!user.supervisorUserId) return user.role === "manager" ? "Owner (direct)" : "-"
    const found = [...users, ...managers].find((row) => row.id === user.supervisorUserId)
    return found ? nameOf(found) : "Assigned supervisor"
  }
  const supervisors = draft.role === "manager" ? [["", "Owner (direct)"] as const, ...users.filter((row) => row.role === "director" && row.status === "active").map((row) => [row.id, nameOf(row)] as const)]
    : draft.role === "setter" && actor.role !== "manager" ? [["", "Choose a manager"] as const, ...managers.map((row) => [row.id, nameOf(row)] as const)] : []
  const term = filters.search.trim().toLowerCase()
  const rows = users.filter((user) => (!term || [user.displayName, user.username, user.email, user.role, supervisor(user)].join(" ").toLowerCase().includes(term))
    && (!filters.role || user.role === filters.role) && (!filters.status || user.status === filters.status))
  const createRoles = query.data?.manageableRoles?.length ? query.data.manageableRoles : actor.role === "owner" ? ROLES.slice(1) : ["setter" as Role]

  // Runs a request, keeping errors visible and the button disabled meanwhile.
  async function run(action: () => Promise<void>) {
    setBusy(true); setError("")
    try { await action(); await query.refetch() } catch (failure) { setError(failure instanceof Error ? failure.message : "Request failed.") } finally { setBusy(false) }
  }
  const update = (user: User, changes: Partial<Draft>) => save({ action: "update", id: user.id, username: user.username, displayName: user.displayName, role: user.role, status: user.status, email: user.email, supervisorUserId: user.supervisorUserId || "", ...changes })
  const open = (user: User | "new") => { setError(""); setDraft(user === "new" ? BLANK : { username: user.username, displayName: user.displayName, role: user.role, status: user.status, supervisorUserId: user.supervisorUserId || "", email: user.email || "" }); setEditing(user) }
  const submit = (event: FormEvent) => { event.preventDefault(); void run(async () => {
    if (edit) await update(edit, draft)
    else { const result = await save({ action: "create", ...draft, status: undefined }); setShown({ password: result.oneTimePassword || "", user: result.user || draft, reset: false }) }
    setEditing(null)
  }) }
  const reset = (user: User) => window.confirm(`Reset password for ${nameOf(user)}? The current password will stop working.`) && run(async () => { const result = await save({ action: "reset", id: user.id }); setShown({ password: result.oneTimePassword || "", user, reset: true }) })
  const toggle = (user: User) => (user.status !== "active" || window.confirm(`Disable ${nameOf(user)}? They will lose access immediately.`)) && run(async () => { await update(user, { status: user.status === "active" ? "disabled" : "active" }) })
  const copy = () => navigator.clipboard.writeText(shown?.password || "").then(() => setCopied("Copied"), () => setCopied("Copy unavailable"))

  const columns: Column<User>[] = [
    ["User", (user) => <><strong>{nameOf(user)}</strong> <span className="muted">{user.username ? `@${user.username}` : "External identity"}</span></>],
    ["Role", (user) => title(user.role)],
    ["Reports to", supervisor],
    ["Test label", (user) => user.email || "-"],
    ["Status", (user) => <span className={`chip ${user.status}`}>{title(user.status)}</span>],
    ["Actions", (user) => <div className="row">
      <button className="btn small" type="button" disabled={!user.username} onClick={() => open(user)}>Edit</button>
      <button className="btn small" type="button" disabled={!user.username || busy} onClick={() => reset(user)}>Reset password</button>
      <button className="btn small" type="button" disabled={!user.username || busy} onClick={() => toggle(user)}>{user.status === "active" ? "Disable" : "Enable"}</button>
    </div>],
  ]

  return <div className="page">
    <PageHead eyebrow="Team hierarchy" title="Internal accounts" sub={query.isPending ? "Loading accounts" : rows.length === users.length ? `${users.length} users` : `${rows.length} of ${users.length} users`}>
      <button className="btn primary" type="button" onClick={() => open("new")}>Add user</button>
    </PageHead>
    {error && !editing ? <div className="error" role="alert">{error}</div> : null}
    {query.error ? <div className="error">{query.error.message}</div> : null}
    <section className="panel stack">
      <div className="row"><Field label="Search"><input type="search" placeholder="Name, username, role" value={filters.search} onChange={(event) => set("search")(event.target.value)} /></Field>
        <Select label="Role" all="All roles" value={filters.role} onChange={set("role")} options={ROLES.map((role) => [role, title(role)] as const)} />
        <Select label="Status" all="All statuses" value={filters.status} onChange={set("status")} options={[["active", "Active"], ["disabled", "Disabled"]]} /></div>
      <Table columns={columns} rows={rows} empty={query.isPending ? "Loading accounts." : "No users match these filters."} />
    </section>

    <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={edit ? "Edit user" : "Add user"} sub={edit ? "Update account access and reporting." : "Create an internal account. The password is generated by the server and shown once."}>
      <form className="grid2" onSubmit={submit}>
        <Field label="Username"><input required autoComplete="off" autoCapitalize="none" placeholder="setter4" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} /></Field>
        <Field label="Display name"><input autoComplete="off" placeholder="VoiceCake Setter 4" value={draft.displayName} onChange={(event) => setDraft({ ...draft, displayName: event.target.value })} /></Field>
        <Field label="Role"><select value={draft.role} disabled={Boolean(edit && (actor.role !== "owner" || edit.role === "owner"))} onChange={(event) => setDraft({ ...draft, role: event.target.value as Role, supervisorUserId: "" })}>{(edit ? ROLES : createRoles).map((role) => <option key={role} value={role}>{title(role)}</option>)}</select></Field>
        {edit ? <Select label="Status" value={draft.status} onChange={(value) => setDraft({ ...draft, status: value as Draft["status"] })} options={[["active", "Active"], ["disabled", "Disabled"]]} /> : null}
        {supervisors.length ? <Field label="Reports to"><select required={draft.role === "setter"} value={draft.supervisorUserId} onChange={(event) => setDraft({ ...draft, supervisorUserId: event.target.value })}>{supervisors.map(([value, text]) => <option key={value || "direct"} value={value}>{text}</option>)}</select></Field> : null}
        <Field label="Test label (optional)"><input autoComplete="off" placeholder="setter4@voicecake.test" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></Field>
        {error ? <p className="error wide" role="alert">{error}</p> : null}
        <div className="row wide"><button className="btn push" type="button" onClick={() => setEditing(null)}>Cancel</button><button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving..." : edit ? "Save changes" : "Create user"}</button></div>
      </form>
    </Modal>

    <Modal open={Boolean(shown)} onClose={() => { setShown(null); setCopied("") }} title={shown?.reset ? "Password reset" : "User created"} sub={`${shown ? nameOf(shown.user) : ""} can sign in with this one-time password. It is shown once, so store it before closing.`}>
      <section>
        <Field label="One-time password"><div className="row"><code className="mono">{shown?.password}</code><button className="btn small" type="button" onClick={() => void copy()}>{copied || "Copy password"}</button></div></Field>
        <button className="btn primary" type="button" onClick={() => setShown(null)}>Done</button>
      </section>
    </Modal>
  </div>
}
