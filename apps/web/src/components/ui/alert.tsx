import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export function Alert({
  className,
  variant = "error",
  ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: "error" | "info" }) {
  return (
    <div
      className={cn(
        "rounded-md px-4 py-3 text-sm",
        variant === "error" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-700",
        className,
      )}
      role="alert"
      {...props}
    />
  );
}
