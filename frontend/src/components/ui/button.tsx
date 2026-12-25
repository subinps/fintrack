import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  [
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-[13px] font-bold",
    "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-45",
    "active:translate-y-px active:scale-[0.97]",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[2]",
  ].join(" "),
  {
    variants: {
      variant: {
        /* The primary action across the app: a white pill with blueprint-blue bold text */
        default:
          "bg-white text-primary-solid shadow-[0_1px_0_0_hsl(0_0%_100%/0.6)_inset,0_10px_24px_-16px_hsl(0_0%_0%/0.8)] hover:bg-white/92 hover:text-primary-solid",
        /* Solid blue, white label - header CTAs. #1170CC clears 4.5:1 under white text */
        cta:
          "bg-primary-solid text-white shadow-[inset_0_1px_0_0_hsl(0_0%_100%/0.16),0_8px_20px_-10px_hsl(var(--primary)/0.8)] hover:bg-primary-solid/90",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[inset_0_1px_0_0_hsl(0_0%_100%/0.14)] hover:bg-destructive/90",
        outline:
          "border border-border-strong bg-transparent text-foreground hover:border-foreground/40 hover:bg-accent",
        secondary:
          "border border-border bg-secondary text-secondary-foreground hover:bg-surface-strong",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-foreground",
        link: "text-primary-strong underline-offset-4 hover:underline",
        success:
          "bg-success text-success-foreground shadow-[inset_0_1px_0_0_hsl(0_0%_100%/0.14)] hover:bg-success/92",
      },
      size: {
        default: "h-10 px-5",
        sm: "h-9 gap-1.5 px-3.5 text-xs",
        lg: "h-12 px-6 text-sm",
        icon: "h-11 w-11 rounded-[14px]",
        "icon-sm": "h-10 w-10 rounded-[12px] [&_svg]:size-4",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
  VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    if (asChild) {
      return (
        <Comp
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          {...props}
        >
          {children}
        </Comp>
      )
    }
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading ? (
          <span className="ft-spark-bars scale-75" aria-hidden="true">
            <span className="ft-spark-bar" style={{ animationDelay: "0ms" }} />
            <span className="ft-spark-bar" style={{ animationDelay: "110ms" }} />
            <span className="ft-spark-bar" style={{ animationDelay: "220ms" }} />
            <span className="ft-spark-bar" style={{ animationDelay: "330ms" }} />
          </span>
        ) : (
          children
        )}
      </Comp>
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
