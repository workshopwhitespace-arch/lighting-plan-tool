"use client"

import * as React from "react"
import { cn } from "cn"
import { AnimatePresence, motion } from "framer-motion"
import { Dialog as SheetPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import {
  fadeVariants,
  panelSlideLeftVariants,
  panelSlideRightVariants,
  sheetSlideBottomVariants,
  sheetSlideTopVariants,
} from "@/lib/animations"
import {
  useAnimatedPresence,
  useControlledOpenState,
} from "@/components/ui/use-radix-motion"
import { XIcon } from "lucide-react"

const SheetOpenContext = React.createContext<boolean>(false)

function Sheet({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Root>) {
  const { isOpen, handleOpenChange } = useControlledOpenState(
    open,
    defaultOpen,
    onOpenChange
  )
  return (
    <SheetOpenContext.Provider value={isOpen}>
      <SheetPrimitive.Root
        data-slot="sheet"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </SheetOpenContext.Provider>
  )
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  const isOpen = React.useContext(SheetOpenContext)

  return (
    <SheetPrimitive.Overlay
      forceMount
      className={cn(
        "fixed inset-0 z-50",
        !isOpen && "pointer-events-none"
      )}
      {...props}
    >
      <AnimatePresence>
        {isOpen ? (
          <motion.div
            key="sheet-overlay-backdrop"
            data-slot="sheet-overlay"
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
    </SheetPrimitive.Overlay>
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
}) {
  const isOpen = React.useContext(SheetOpenContext)
  const { shouldMount, handleExitComplete } = useAnimatedPresence(isOpen)

  if (!shouldMount) {
    return null
  }

  const slideVariants =
    side === "left"
      ? panelSlideLeftVariants
      : side === "right"
        ? panelSlideRightVariants
        : side === "top"
          ? sheetSlideTopVariants
          : sheetSlideBottomVariants

  return (
    <SheetPortal forceMount>
      <SheetOverlay />
      <SheetPrimitive.Content
        forceMount
        data-slot="sheet-content"
        data-side={side}
        className={cn(
          "fixed z-50 flex flex-col outline-none data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
          className,
          "!bg-transparent !border-0 !shadow-none !ring-0 !p-0 !rounded-none !overflow-visible",
          !isOpen && "pointer-events-none"
        )}
        {...props}
      >
        <AnimatePresence onExitComplete={handleExitComplete}>
          {isOpen ? (
            <motion.div
              key={`sheet-motion-surface-${side}`}
              variants={slideVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className={cn(
                "relative flex h-full min-h-0 flex-1 flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg",
                side === "left" && "border-r",
                side === "right" && "border-l",
                side === "top" && "border-b",
                side === "bottom" && "border-t",
                className,
                "!w-full !max-w-full"
              )}
            >
              {children}
              {showCloseButton && (
                <SheetPrimitive.Close data-slot="sheet-close" asChild>
                  <Button
                    variant="ghost"
                    className="absolute top-3 right-3"
                    size="icon-sm"
                  >
                    <XIcon />
                    <span className="sr-only">Close</span>
                  </Button>
                </SheetPrimitive.Close>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </SheetPrimitive.Content>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-0.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-base font-medium text-foreground",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
