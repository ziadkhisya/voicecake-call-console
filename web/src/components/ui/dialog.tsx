import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"
import type * as React from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export const Dialog: typeof DialogPrimitive.Root = DialogPrimitive.Root
export const DialogClose: typeof DialogPrimitive.Close = DialogPrimitive.Close

/** Centered modal in the Coss style. `vc-tokens` gives the portalled popup the page palette. */
export function DialogPopup({
  className,
  children,
  showCloseButton = true,
  closeLabel = "Close dialog",
  ...props
}: DialogPrimitive.Popup.Props & { showCloseButton?: boolean; closeLabel?: string }): React.ReactElement {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-all duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <div className="vc-tokens pointer-events-none fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
        <DialogPrimitive.Popup
          className={cn(
            "pointer-events-auto relative flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-y-auto rounded-2xl border bg-popover text-popover-foreground shadow-lg/5 transition-[opacity,scale] duration-200 data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0",
            className,
          )}
          data-slot="dialog-popup"
          {...props}
        >
          {children}
          {showCloseButton ? (
            <DialogPrimitive.Close aria-label={closeLabel} className="absolute end-3 top-3" render={<Button size="icon-sm" variant="ghost" />}>
              <XIcon />
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Popup>
      </div>
    </DialogPrimitive.Portal>
  )
}

export function DialogHeader({ className, ...props }: React.ComponentProps<"div">): React.ReactElement {
  return <div className={cn("flex flex-col gap-1.5 px-6 pt-6 pb-3 pe-12", className)} data-slot="dialog-header" {...props} />
}

export function DialogBody({ className, ...props }: React.ComponentProps<"div">): React.ReactElement {
  return <div className={cn("px-6 py-3", className)} data-slot="dialog-body" {...props} />
}

export function DialogFooter({ className, ...props }: React.ComponentProps<"div">): React.ReactElement {
  return <div className={cn("flex flex-col-reverse gap-2 border-t bg-muted/72 px-6 py-4 sm:flex-row sm:justify-end", className)} data-slot="dialog-footer" {...props} />
}

export function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props): React.ReactElement {
  return <DialogPrimitive.Title className={cn("font-heading font-semibold text-lg leading-tight", className)} data-slot="dialog-title" {...props} />
}

export function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props): React.ReactElement {
  return <DialogPrimitive.Description className={cn("text-muted-foreground text-sm", className)} data-slot="dialog-description" {...props} />
}

export { DialogPrimitive }
