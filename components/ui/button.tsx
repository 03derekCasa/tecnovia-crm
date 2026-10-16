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
        variant === "primary" && "bg-[#111116] text-white shadow-sm hover:bg-[#2a2a31]",
        variant === "accent" && "bg-brand-500 text-[#111116] shadow-sm hover:bg-brand-300",
        variant === "secondary" && "border border-[#D2D1DD] bg-white text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]",
        variant === "danger" && "bg-clay-500 text-white hover:bg-clay-600",
        variant === "ghost" && "text-[#55545F] hover:bg-[#E9E8F0] hover:text-[#111116]",
        className
      )}
      {...props}
    />
  )
);
Button.displayName = "Button";
