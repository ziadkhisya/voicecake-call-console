import { useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Navigate, useNavigate } from "react-router-dom"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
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
      <Card className="vc-login-card" render={<section aria-labelledby="loginTitle" />}>
        <CardHeader className="vc-login-header">
          <div className="vc-login-identity">
            <div className="vc-login-mark" aria-hidden="true">VC</div>
            <span className="vc-login-kicker">VoiceCake</span>
          </div>
          <CardTitle className="vc-login-title" render={<h1 id="loginTitle" />}>
            Sign in
          </CardTitle>
          <CardDescription className="vc-login-description">
            Use internal VoiceCake account. Username only; no email needed.
          </CardDescription>
        </CardHeader>
        <CardPanel className="vc-login-panel">
          <form className="vc-login-form" onSubmit={handleSubmit} aria-busy={submitting}>
            <Field name="username" invalid={Boolean(error)}>
              <FieldLabel htmlFor="loginUsername">Username</FieldLabel>
              <Input
                id="loginUsername"
                className="vc-login-input"
                name="username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                aria-describedby={error ? "loginError" : undefined}
                aria-invalid={Boolean(error)}
                required
              />
            </Field>
            <Field name="password" invalid={Boolean(error)}>
              <FieldLabel htmlFor="loginPassword">Password</FieldLabel>
              <Input
                id="loginPassword"
                className="vc-login-input"
                name="password"
                type="password"
                autoComplete="current-password"
                aria-describedby={error ? "loginError" : undefined}
                aria-invalid={Boolean(error)}
                required
              />
            </Field>
            {error ? (
              <Alert id="loginError" className="vc-login-alert" variant="error">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button className="vc-login-submit" type="submit" size="lg" loading={submitting}>
              {submitting ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </CardPanel>
      </Card>
    </main>
  )
}
