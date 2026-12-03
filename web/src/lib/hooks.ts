import { useState } from "react"

// Filter state with a per-key setter and a reset.
export function useFilters<T extends Record<string, string>>(initial: T) {
  const [filters, setFilters] = useState(initial)
  const set = (key: keyof T) => (value: string) => setFilters((current) => ({ ...current, [key]: value }))
  return [filters, set, () => setFilters(initial)] as const
}

// Unique [value, label] pairs, sorted by label.
export function optionsFrom<T>(rows: T[], pick: (row: T) => [string, string] | undefined) {
  return [...new Map(rows.map(pick).filter((pair): pair is [string, string] => Boolean(pair?.[0]))).entries()].sort((a, b) => a[1].localeCompare(b[1]))
}

// Runs a request with a busy flag; keeps the last success message or error for display.
export function useRun(after?: () => unknown) {
  const [state, setState] = useState({ busy: false, message: "", error: "" })
  async function run(action: () => Promise<string | void>) {
    setState((current) => ({ ...current, busy: true, error: "" }))
    try { const message = await action(); await after?.(); setState((current) => ({ busy: false, message: message || current.message, error: "" })) }
    catch (failure) { setState((current) => ({ ...current, busy: false, error: failure instanceof Error ? failure.message : "Request failed." })) }
  }
  return { ...state, run }
}
