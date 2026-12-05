import { useState } from "react";

import { cn } from "@/lib/utils";

type Size = "sm" | "md" | "lg";

const sizes: Record<Size, string> = {
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-16 text-xl",
};

export function UserAvatar({
  src,
  name,
  size = "md",
  className,
}: {
  src: string | null | undefined;
  name: string;
  size?: Size;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().slice(0, 2).toUpperCase() || "SP";

  if (!src || failed) {
    return (
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-slate-900 font-semibold text-white",
          sizes[size],
          className,
        )}
      >
        {initials}
      </span>
    );
  }

  return (
    <img
      alt={`${name} 的头像`}
      className={cn(
        "shrink-0 rounded-full border border-slate-200 object-cover",
        sizes[size],
        className,
      )}
      referrerPolicy="no-referrer"
      src={src}
      onError={() => setFailed(true)}
    />
  );
}
