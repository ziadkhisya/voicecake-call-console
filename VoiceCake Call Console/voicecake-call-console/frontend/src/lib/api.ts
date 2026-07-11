export type Role = "owner" | "director" | "manager" | "setter"

export type Capabilities = {
  manageUsers?: boolean
  [key: string]: boolean | undefined
}

export type SessionUser = {
  id: string
  username: string
  email: string
  displayName: string
  role: Role
  status: "active" | "disabled"
  capabilities: Capabilities
}

type ApiErrorPayload = {
  error?: string
  [key: string]: unknown
}

export class ApiError extends Error {
  status: number
  payload: ApiErrorPayload

  constructor(status: number, payload: ApiErrorPayload, fallback: string) {
    super(payload.error || fallback)
    this.name = "ApiError"
    this.status = status
    this.payload = payload
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const body = options.body
  const isRawBody = body instanceof FormData || body instanceof Blob
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: {
      ...(body && !isRawBody ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  })
  const contentType = response.headers.get("Content-Type") || ""
  const payload = contentType.includes("application/json")
    ? ((await response.json()) as T & ApiErrorPayload)
    : ((await response.text()) as T)

  if (!response.ok) {
    const errorPayload = typeof payload === "object" && payload !== null ? payload : {}
    throw new ApiError(response.status, errorPayload, response.statusText || "Request failed.")
  }
  return payload as T
}

type ConfigResponse = {
  user?: Omit<SessionUser, "capabilities"> & { capabilities?: Capabilities }
  capabilities?: Capabilities
}

export async function getCurrentUser(): Promise<SessionUser> {
  const config = await apiRequest<ConfigResponse>("/api/config")
  if (!config.user) throw new ApiError(403, { error: "Access denied." }, "Access denied.")
  return {
    ...config.user,
    capabilities: config.capabilities || config.user.capabilities || {},
  }
}
