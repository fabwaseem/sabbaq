import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { btnDanger, btnGhost, btnPrimary, btnSecondary, btnSm } from "@/components/ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva("[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0", {
  variants: {
    variant: {
      default: btnPrimary,
      outline: btnSecondary,
      ghost: btnGhost,
      destructive: btnDanger,
    },
    size: {
      default: "",
      sm: btnSm,
      icon: "h-9 w-9 px-0",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, type = "button", ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} type={asChild ? undefined : type} {...props} />;
}
