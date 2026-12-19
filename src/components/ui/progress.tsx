"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Progress({
  className,
  value,
  max = 100,
  indeterminate = false,
  indicatorClassName,
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  indeterminate?: boolean
  indicatorClassName?: string
}) {
  const safeMax = max > 0 ? max : 100
  const percentage = indeterminate
    ? undefined
    : Math.min(Math.max(((value ?? 0) / safeMax) * 100, 0), 100)

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={indeterminate ? null : (percentage ?? 0)}
      max={100}
      className={cn(
        "relative flex h-1.5 w-full items-center overflow-hidden rounded-full bg-foreground/10 [container-type:inline-size]",
        className
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "h-full rounded-full bg-primary transition-[width] duration-200 ease-out",
          indeterminate &&
            "w-2/5 animate-progress-indeterminate motion-reduce:w-1/2 motion-reduce:animate-none motion-reduce:opacity-70",
          indicatorClassName
        )}
        style={
          indeterminate
            ? undefined
            : {
                width: `${percentage}%`,
                minWidth: (percentage ?? 0) > 0 ? 2 : 0,
              }
        }
      />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
