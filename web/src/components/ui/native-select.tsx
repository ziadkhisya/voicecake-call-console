import { ChevronDownIcon } from "lucide-react"
import type * as React from "react"

import { cn } from "@/lib/utils"

export type NativeSelectProps = Omit<React.ComponentPropsWithRef<"select">, "size"> & {
  size?: "sm" | "default"
}

/**
 * A browser <select> dressed like the Coss Input. Used for filters and forms: it keeps native keyboard
 * and mobile pickers, works with plain form submits, and reads as a combobox to assistive tech and tests.
 */
export function NativeSelect({ className, size = "default", children, ...props }: NativeSelectProps): React.ReactElement {
  return (
    <span
      className={cn(
        "relative inline-flex w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding text-foreground shadow-xs/5 ring-ring/24 transition-shadow has-focus-visible:border-ring has-focus-visible:ring-[3px] has-disabled:opacity-64 dark:bg-input/32",
        className,
      )}
      data-size={size}
      data-slot="native-select-control"
    >
      <select
        className={cn(
          "h-8.5 w-full min-w-0 cursor-pointer appearance-none truncate rounded-[inherit] bg-transparent ps-[calc(--spacing(3)-1px)] pe-8 text-base outline-none disabled:cursor-not-allowed sm:h-7.5 sm:text-sm [&>option]:bg-popover [&>option]:text-popover-foreground",
          size === "sm" && "h-7.5 ps-[calc(--spacing(2.5)-1px)] sm:h-6.5",
        )}
        data-slot="native-select"
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  )
}
