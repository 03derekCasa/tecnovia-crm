"use client";
import { useFormStatus } from "react-dom";
import { LoaderCircle } from "lucide-react";
import { clsx } from "clsx";

export function SubmitButton({
  children,
  pendingText = "Guardando…",
  className,
  variant = "primary",
  pending: pendingOverride,
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  variant?: "primary" | "secondary" | "danger" | "accent" | "success";
  /** Explicit pending state for forms that submit through `onSubmit` instead of `action=`. */
  pending?: boolean;
}) {
  const formStatus = useFormStatus();
  const pending = pendingOverride ?? formStatus.pending;
  const styles = {
    primary: "bg-ink text-white hover:bg-ink-hover",
    accent: "bg-brand-500 text-white hover:bg-brand-600",
    success: "bg-success-500 text-ink hover:bg-success-300",
    secondary: "border border-line-strong bg-white text-secondary hover:bg-card",
    danger: "bg-clay-500 text-white hover:bg-clay-600",
  };
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={clsx("inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-xs font-bold transition disabled:cursor-wait disabled:opacity-60", styles[variant], className)}
    >
      {pending && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
      {pending ? pendingText : children}
    </button>
  );
}
