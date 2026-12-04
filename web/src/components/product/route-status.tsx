import type * as React from "react"

import { cn } from "@/lib/utils"

/** Full-screen status shown while the account loads, while a tab signs in again, or when loading fails. */
export function RouteStatus({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return (
    <div className="vc-tokens grid min-h-dvh place-items-center bg-background p-6">
      <div role={error ? "alert" : "status"} className="flex flex-col items-center gap-3.5 text-center">
        <span aria-hidden="true" className="grid size-11 place-items-center rounded-xl border font-mono text-sm font-semibold text-success-foreground">VC</span>
        {error ? null : <span aria-hidden="true" className="size-[22px] animate-spin rounded-full border-2 border-border border-t-primary motion-reduce:animate-none" />}
        <p className={cn("text-sm", error ? "font-semibold text-destructive-foreground" : "text-muted-foreground")}>{children}</p>
      </div>
    </div>
  )
}
