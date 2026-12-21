import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding font-semibold whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-emergency [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-elevation-1 hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_14%)]",
        navy: "bg-navy text-navy-foreground shadow-elevation-1 hover:bg-[color-mix(in_oklch,var(--navy),var(--primary)_25%)]",
        emergency:
          "bg-emergency text-emergency-foreground shadow-elevation-1 hover:bg-[color-mix(in_oklch,var(--emergency),black_14%)] focus-visible:outline-emergency focus-visible:ring-emergency/30",
        success:
          "bg-success text-success-foreground shadow-elevation-1 hover:bg-[color-mix(in_oklch,var(--success),black_12%)]",
        outline:
          "border-input bg-card text-foreground hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_6%)]",
        ghost: "text-foreground hover:bg-muted aria-expanded:bg-muted",
        destructive:
          "border-emergency/40 bg-emergency-subtle text-emergency-strong hover:bg-[color-mix(in_oklch,var(--emergency-subtle),var(--emergency)_12%)]",
        link: "h-auto px-0 text-primary underline underline-offset-4 hover:decoration-2",
      },
      size: {
        sm: "h-8 gap-1.5 px-3 text-sm",
        default: "h-10 gap-2 px-4 text-sm",
        lg: "h-12 gap-2 px-5 text-base [&_svg:not([class*='size-'])]:size-5",
        xl: "h-14 gap-3 rounded-lg px-6 text-lg [&_svg:not([class*='size-'])]:size-6",
        "icon-sm": "size-8",
        icon: "size-10",
        "icon-lg": "size-12 [&_svg:not([class*='size-'])]:size-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
