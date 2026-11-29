"use client"

import * as React from "react"
import { cn } from "cn"
import { AnimatePresence, motion } from "framer-motion"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { dialogContentVariants, fadeVariants } from "@/lib/animations"
import {
  useAnimatedPresence,
  useControlledOpenState,
} from "@/components/ui/use-radix-motion"
import { XIcon } from "lucide-react"

const DialogOpenContext = React.createContext<boolean>(false)

function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const { isOpen, handleOpenChange } = useControlledOpenState(
    open,
    defaultOpen,
    onOpenChange
  )
  return (
    <DialogOpenContext.Provider value={isOpen}>
      <DialogPrimitive.Root
        data-slot="dialog"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </DialogOpenContext.Provider>
  )
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  const isOpen = React.useContext(DialogOpenContext)

  return (
    <DialogPrimitive.Overlay
      forceMount
      className={cn(
        "fixed inset-0 isolate z-50",
        !isOpen && "pointer-events-none"
      )}
      {...props}
    >
      <AnimatePresence>
        {isOpen ? (
          <motion.div
            key="dialog-overlay-backdrop"
            data-slot="dialog-overlay"
            variants={fadeVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className={cn(
              "fixed inset-0 bg-black/20 backdrop-blur-[1px]",
              isOpen ? "pointer-events-auto" : "pointer-events-none",
              className
            )}
          />
        ) : null}
      </AnimatePresence>
    </DialogPrimitive.Overlay>
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const isOpen = React.useContext(DialogOpenContext)
  const { shouldMount, handleExitComplete } = useAnimatedPresence(isOpen)

  if (!shouldMount) {
    return null
  }

  return (
    <DialogPortal forceMount>
      <DialogOverlay />
      <DialogPrimitive.Content
        forceMount
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 outline-none sm:max-w-sm",
          className,
          "!bg-transparent !border-0 !shadow-none !ring-0 !p-0 !rounded-none !overflow-visible",
          !isOpen && "pointer-events-none"
        )}
        {...props}
      >
        <AnimatePresence onExitComplete={handleExitComplete}>
          {isOpen ? (
            <motion.div
              key="dialog-motion-surface"
              variants={dialogContentVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{ transformOrigin: "center" }}
              className={cn(
                "relative flex min-h-0 max-h-[calc(100svh-2rem)] flex-col gap-4 overflow-y-auto rounded-xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/10",
                className,
                "!w-full !max-w-full"
              )}
            >
              {children}
              {showCloseButton && (
                <DialogPrimitive.Close data-slot="dialog-close" asChild>
                  <Button
                    variant="ghost"
                    className="absolute top-2 right-2"
                    size="icon-sm"
                  >
                    <XIcon />
                    <span className="sr-only">Close</span>
                  </Button>
                </DialogPrimitive.Close>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-none font-medium",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
