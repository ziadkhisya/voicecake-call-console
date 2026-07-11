import { useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Navigate, useNavigate } from "react-router-dom"

import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type LoginResponse = { ok: boolean }

export function LoginPage() {
  const currentUser = useCurrentUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  if (currentUser.data) return <Navigate to="/" replace />

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setError("")
    setSubmitting(true)
    try {
      await apiRequest<LoginResponse>("/api/login", {
        method: "POST",
        body: JSON.stringify({ username: form.get("username"), password: form.get("password") }),
      })
      formElement.reset()
      await queryClient.invalidateQueries({ queryKey: currentUserQueryKey })
      navigate("/", { replace: true })
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sign-in failed.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="vc-login-body">
      <section className="vc-login-shell">
        <div className="vc-login-card" aria-labelledby="loginTitle">
          <div className="vc-login-mark">VC</div>
          <span className="brand-kicker">VoiceCake</span>
          <h1 id="loginTitle">Sign in</h1>
          <p>Use internal VoiceCake account. Username only; no email needed.</p>
          <form className="vc-login-form" onSubmit={handleSubmit}>
            <label className="field">
              <span>Username</span>
              <input name="username" type="text" autoComplete="username" autoCapitalize="none" required />
            </label>
            <label className="field">
              <span>Password</span>
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            {error ? <p className="vc-form-error" role="alert">{error}</p> : null}
            <button className="primary-btn" type="submit" disabled={submitting}>
              {submitting ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}
