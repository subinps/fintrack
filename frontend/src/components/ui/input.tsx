import * as React from "react"
import { Eye, EyeOff } from "lucide-react"

import { cn } from "@/lib/utils"

export interface InputProps extends React.ComponentProps<"input"> {
  /** Disable the automatic show/hide toggle on `type="password"` inputs (e.g. when rendering a custom toggle). */
  hidePasswordToggle?: boolean
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, hidePasswordToggle = false, autoCorrect, autoCapitalize, spellCheck, ...props }, ref) => {
    const isEmail = type === "email"
    const [revealed, setRevealed] = React.useState(false)
    const isPassword = type === "password"
    const showToggle = isPassword && !hidePasswordToggle
    const effectiveType = showToggle && revealed ? "text" : type

    const inputEl = (
      <input
        type={effectiveType}
        autoCorrect={autoCorrect ?? (isEmail ? "off" : undefined)}
        autoCapitalize={autoCapitalize ?? (isEmail ? "none" : undefined)}
        spellCheck={spellCheck ?? (isEmail ? false : undefined)}
        className={cn(
          "flex h-11 w-full rounded-control border border-input bg-card px-3 py-2 text-base text-foreground sm:h-10 sm:text-sm",
          "transition-[border-color,box-shadow] duration-150",
          "file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
          "placeholder:text-muted-foreground/80",
          "hover:border-border-strong",
          "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25",
          "aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive/20",
          "disabled:cursor-not-allowed disabled:opacity-50",
          showToggle && "pr-11",
          className
        )}
        ref={ref}
        {...props}
      />
    )

    if (!showToggle) return inputEl

    return (
      <div className="relative w-full">
        {inputEl}
        <button
          type="button"
          onClick={() => setRevealed((prev) => !prev)}
          disabled={props.disabled}
          aria-label={revealed ? "Hide password" : "Show password"}
          aria-pressed={revealed}
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50"
        >
          {revealed ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </div>
    )
  }
)
Input.displayName = "Input"

export { Input }
