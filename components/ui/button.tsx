import { clsx } from "clsx";
import { forwardRef, type ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost" | "accent";
  size?: "sm" | "md";
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "min-h-9 px-3 text-xs" : "min-h-10 px-4 text-sm",
        variant === "primary" && "bg-ink text-white shadow-sm hover:bg-ink-hover",
        variant === "accent" && "bg-brand-500 text-white shadow-sm hover:bg-brand-600",
        variant === "secondary" && "border border-line-strong bg-white text-secondary hover:bg-card hover:text-ink",
        variant === "danger" && "bg-clay-500 text-white hover:bg-clay-600",
        variant === "ghost" && "text-secondary hover:bg-surface-hover hover:text-ink",
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
