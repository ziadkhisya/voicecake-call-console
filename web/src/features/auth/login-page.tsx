import { useEffect, useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Navigate, useNavigate, useSearchParams } from "react-router-dom"

import { Field } from "@/components/kit"
import { hasTabSession, markTabSignedIn } from "@/features/auth/tab-session"
import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

const THEME_KEY = "voicecake.theme"
// Storage can be blocked in locked-down browsers; the theme then just isn't remembered.
const storedTheme = () => { try { return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light" } catch { return "light" } }

export function LoginPage() {
  const currentUser = useCurrentUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [theme, setTheme] = useState(storedTheme)
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.vcTheme = theme
    document.documentElement.classList.toggle("dark", theme === "dark")
    try { localStorage.setItem(THEME_KEY, theme) } catch { /* best effort */ }
  }, [theme])

  if (currentUser.data && hasTabSession()) return <Navigate to="/" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setError("")
    setSubmitting(true)
    try {
      await apiRequest("/api/login", { method: "POST", body: JSON.stringify({ username: form.get("username"), password: form.get("password") }) })
      formElement.reset()
      markTabSignedIn()
      await queryClient.invalidateQueries({ queryKey: currentUserQueryKey })
      navigate("/", { replace: true })
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : "Sign-in failed.") }
    finally { setSubmitting(false) }
  }

  const invalid = error ? { "aria-invalid": true, "aria-describedby": "loginError" } : {}
  return <main className="vc-body login">
    <label className="row login-theme"><input className="check" type="checkbox" checked={theme === "dark"} onChange={(event) => setTheme(event.target.checked ? "dark" : "light")} />Dark mode</label>
    <section className="panel page" aria-labelledby="loginTitle">
      <span className="brand-mark" aria-hidden="true">VC</span>
      <div><h1 id="loginTitle">Welcome to VCC</h1><p className="muted">Log in and start fucking dialing.</p></div>
      <form className="list" onSubmit={submit} aria-busy={submitting}>
        <Field label="Username"><input name="username" autoComplete="username" autoCapitalize="none" required {...invalid} /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required {...invalid} /></Field>
        {error ? <div id="loginError" className="error" role="alert">{error}</div> : params.get("reason") === "idle" ? <p className="muted" role="status">Signed out after 30 minutes of inactivity.</p> : null}
        <button className="btn primary" type="submit" disabled={submitting}>{submitting ? "Logging in…" : "Login"}</button>
      </form>
    </section>
  </main>
}
