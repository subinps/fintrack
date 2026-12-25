import {
  CircleCheck,
  Info,
  OctagonX,
  TriangleAlert,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"

type ToasterProps = React.ComponentProps<typeof Sonner>

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={(resolvedTheme === "dark" ? "dark" : "light") as ToasterProps["theme"]}
      position="bottom-right"
      expand
      richColors={false}
      closeButton
      gap={10}
      offset={{ bottom: 76, right: 20 }}
      mobileOffset={{ bottom: 84, left: 12, right: 12 }}
      className="toaster group"
      icons={{
        success: <CircleCheck className="ft-toast-check-pop h-4 w-4 text-success" />,
        info: <Info className="h-4 w-4 text-primary" />,
        warning: <TriangleAlert className="h-4 w-4 text-warning" />,
        error: <OctagonX className="h-4 w-4 text-destructive" />,
        loading: (
          <span className="ft-spark-bars scale-75" aria-hidden="true">
            <span className="ft-spark-bar" style={{ animationDelay: "0ms" }} />
            <span className="ft-spark-bar" style={{ animationDelay: "120ms" }} />
            <span className="ft-spark-bar" style={{ animationDelay: "240ms" }} />
          </span>
        ),
      }}
      toastOptions={{
        duration: 4200,
        classNames: {
          toast:
            "ft-toast group toast group-[.toaster]:rounded-[20px] group-[.toaster]:border group-[.toaster]:border-border/85 group-[.toaster]:bg-card/90 group-[.toaster]:px-4 group-[.toaster]:py-3 group-[.toaster]:text-foreground group-[.toaster]:shadow-lifted group-[.toaster]:backdrop-blur-xl",
          title: "group-[.toast]:text-[13px] group-[.toast]:font-semibold group-[.toast]:tracking-[-0.01em]",
          description: "group-[.toast]:mt-0.5 group-[.toast]:text-[12px] group-[.toast]:leading-snug group-[.toast]:text-muted-foreground",
          icon: "ft-toast-icon",
          actionButton:
            "group-[.toast]:rounded-full group-[.toast]:bg-primary-solid group-[.toast]:px-3 group-[.toast]:py-1 group-[.toast]:text-[11.5px] group-[.toast]:font-semibold group-[.toast]:text-primary-foreground group-[.toast]:transition-transform group-[.toast]:hover:scale-[1.02]",
          cancelButton:
            "group-[.toast]:rounded-full group-[.toast]:border group-[.toast]:border-border group-[.toast]:bg-surface group-[.toast]:px-3 group-[.toast]:py-1 group-[.toast]:text-[11.5px] group-[.toast]:font-medium group-[.toast]:text-muted-foreground",
          closeButton:
            "ft-toast-close group-[.toast]:border-border/80 group-[.toast]:bg-card/95 group-[.toast]:text-muted-foreground group-[.toast]:hover:text-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
