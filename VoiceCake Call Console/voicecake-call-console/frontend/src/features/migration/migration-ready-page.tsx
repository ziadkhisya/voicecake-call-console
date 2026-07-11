import { ArrowUpRight, CheckCircle2 } from "lucide-react"

import { Button } from "@/components/ui/button"

export function MigrationReadyPage() {
  return (
    <main className="grid min-h-[calc(100dvh-32px)] place-items-center p-6 text-foreground">
      <section className="w-full max-w-xl rounded-xl border bg-card p-8 shadow-sm">
        <div className="mb-5 flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <CheckCircle2 className="size-5" aria-hidden="true" />
        </div>
        <p className="mb-2 text-sm font-medium text-muted-foreground">VoiceCake React migration</p>
        <h1 className="text-2xl font-semibold tracking-tight">Batch 2 shell ready</h1>
        <p className="mt-3 max-w-prose text-sm leading-6 text-muted-foreground">
          This route remains on the legacy frontend until its migration batch. Authentication, shared shell, and Users are available in React; legacy production routes remain unchanged.
        </p>
        <Button className="mt-6" asChild>
          <a href="http://127.0.0.1:8765/">
            Open current console
            <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
          </a>
        </Button>
      </section>
    </main>
  )
}
