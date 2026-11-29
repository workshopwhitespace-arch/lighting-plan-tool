"use client"

import * as React from "react"
import { cn } from "cn"
import { AnimatePresence, motion } from "framer-motion"
import { Popover as PopoverPrimitive } from "radix-ui"
import { fadeScaleVariants } from "@/lib/animations"
import {
  useAnimatedPresence,
  useControlledOpenState,
} from "@/components/ui/use-radix-motion"

const PopoverOpenContext = React.createContext<boolean>(false)

function Popover({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  const { isOpen, handleOpenChange } = useControlledOpenState(
    open,
    defaultOpen,
    onOpenChange
  )
  return (
    <PopoverOpenContext.Provider value={isOpen}>
      <PopoverPrimitive.Root
        data-slot="popover"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </PopoverOpenContext.Provider>
  )
}

function PopoverTrigger({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />
}

function PopoverContent({
  className,
  align = "center",
  sideOffset = 4,
  children,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  const isOpen = React.useContext(PopoverOpenContext)
  const { shouldMount, handleExitComplete } = useAnimatedPresence(isOpen)

  if (!shouldMount) {
    return null
  }

  return (
    <PopoverPrimitive.Portal forceMount>
      <PopoverPrimitive.Content
        forceMount
        align={align}
        sideOffset={sideOffset}
        className={cn("z-[60] outline-none", !isOpen && "pointer-events-none")}
        {...props}
      >
        <AnimatePresence onExitComplete={handleExitComplete}>
          {isOpen ? (
            <motion.div
              key="popover-motion-content"
              data-slot="popover-content"
              variants={fadeScaleVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              style={{
                transformOrigin: "var(--radix-popover-content-transform-origin)",
              }}
              className={cn(
                "w-72 max-w-[calc(100vw-1.5rem)] rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-none",
                className
              )}
            >
              {children}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  )
}

function PopoverAnchor({
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Anchor>) {
  return <PopoverPrimitive.Anchor data-slot="popover-anchor" {...props} />
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor }

