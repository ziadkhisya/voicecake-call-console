import { useEffect, useState, type FormEvent } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowRightIcon, LockKeyholeIcon, MoonIcon, UserRoundIcon } from "lucide-react"
import { Navigate, useNavigate, useSearchParams } from "react-router-dom"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { hasTabSession, markTabSignedIn } from "@/features/auth/tab-session"
import { currentUserQueryKey, useCurrentUser } from "@/features/auth/use-current-user"
import { apiRequest } from "@/lib/api"

type LoginResponse = { ok: boolean }
type Theme = "light" | "dark"

const THEME_KEY = "voicecake.theme"
const terminalPositions = ["top-left", "top-right", "bottom-left", "bottom-right"] as const

function storedTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
}

function LoginCircuitBackdrop() {
  return (
    <div className="vc-login-circuit" aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="none">
        <g className="vc-login-traces">
          <path d="M0 139H48M0 151H48M0 163H48M174 151H196M214 151H360L458 249V340L532 414" />
          <path d="M0 737H48M0 749H48M0 761H48M174 749H196M214 749H360L458 651V560L532 486" />
          <path d="M1440 139H1392M1440 151H1392M1440 163H1392M1266 151H1244M1226 151H1080L982 249V340L908 414" />
          <path d="M1440 737H1392M1440 749H1392M1440 761H1392M1266 749H1244M1226 749H1080L982 651V560L908 486" />
        </g>
        <g className="vc-login-nodes">
          <rect x="196" y="141" width="18" height="20" rx="5" /><circle cx="205" cy="151" r="3" />
          <rect x="196" y="739" width="18" height="20" rx="5" /><circle cx="205" cy="749" r="3" />
          <rect x="1226" y="141" width="18" height="20" rx="5" /><circle cx="1235" cy="151" r="3" />
          <rect x="1226" y="739" width="18" height="20" rx="5" /><circle cx="1235" cy="749" r="3" />
        </g>
      </svg>
      {terminalPositions.map((position) => (
        <span className={`vc-login-terminal vc-login-terminal--${position}`} key={position}>
          <span className="vc-login-terminal-dots" />
        </span>
      ))}
    </div>
  )
}

export function LoginPage() {
  const currentUser = useCurrentUser()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const signedOutIdle = searchParams.get("reason") === "idle"
  const [theme, setTheme] = useState(storedTheme)
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    document.documentElement.dataset.vcTheme = theme
    document.documentElement.classList.toggle("dark", theme === "dark")
    try {
      window.localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Storage can be unavailable in locked-down browser contexts.
    }
  }, [theme])

  if (currentUser.data && hasTabSession()) return <Navigate to="/" replace />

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
      markTabSignedIn()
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
      <LoginCircuitBackdrop />
      <Label className="vc-login-theme-toggle" htmlFor="loginThemeSwitch">
        <MoonIcon aria-hidden="true" />
        <span>Dark mode</span>
        <Switch
          id="loginThemeSwitch"
          checked={theme === "dark"}
          onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
        />
      </Label>
      <Card className="vc-login-card" render={<section aria-labelledby="loginTitle" />}>
        <CardHeader className="vc-login-header">
          <div className="vc-login-signal-lockup" aria-hidden="true">
            <span className="vc-login-signal-dots vc-login-signal-dots--left" />
            <div className="vc-login-mark">VC</div>
            <span className="vc-login-signal-dots vc-login-signal-dots--right" />
          </div>
          <CardTitle className="vc-login-title" render={<h1 id="loginTitle" />}>
            Welcome to VCC
          </CardTitle>
          <CardDescription className="vc-login-description">
            Log in and start fucking dialing.
          </CardDescription>
        </CardHeader>
        <CardPanel className="vc-login-panel">
          <form className="vc-login-form" onSubmit={handleSubmit} aria-busy={submitting}>
            <Field name="username" invalid={Boolean(error)}>
              <FieldLabel className="sr-only" htmlFor="loginUsername">Username</FieldLabel>
              <InputGroup className="vc-login-input">
                <InputGroupInput
                  id="loginUsername"
                  name="username"
                  type="text"
                  placeholder="Username"
                  autoComplete="username"
                  autoCapitalize="none"
                  aria-describedby={error ? "loginError" : undefined}
                  aria-invalid={error ? true : undefined}
                  required
                />
                <InputGroupAddon align="inline-start">
                  <UserRoundIcon aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            <Field name="password" invalid={Boolean(error)}>
              <FieldLabel className="sr-only" htmlFor="loginPassword">Password</FieldLabel>
              <InputGroup className="vc-login-input">
                <InputGroupInput
                  id="loginPassword"
                  name="password"
                  type="password"
                  placeholder="Password"
                  autoComplete="current-password"
                  aria-describedby={error ? "loginError" : undefined}
                  aria-invalid={error ? true : undefined}
                  required
                />
                <InputGroupAddon align="inline-start">
                  <LockKeyholeIcon aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </Field>
            {error ? (
              <Alert id="loginError" className="vc-login-alert" variant="error">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : signedOutIdle ? (
              <Alert className="vc-login-alert" variant="info">
                <AlertDescription>Signed out after 30 minutes of inactivity.</AlertDescription>
              </Alert>
            ) : null}
            <Button className="vc-login-submit" type="submit" size="lg" loading={submitting}>
              <span className="vc-login-submit-sheen" aria-hidden="true" />
              <span className="vc-login-submit-icon" aria-hidden="true">
                <ArrowRightIcon />
              </span>
              <span>{submitting ? "Logging in…" : "Login"}</span>
            </Button>
          </form>
        </CardPanel>
      </Card>
    </main>
  )
}
