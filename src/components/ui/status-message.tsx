import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type StatusTone = "neutral" | "success" | "warning" | "error";

const toneClasses: Record<StatusTone, string> = {
  neutral: "border-border bg-surface-muted text-muted-foreground",
  success: "border-[#B9DDCA] bg-[var(--success-surface)] text-[var(--success)]",
  warning: "border-[#ECD29C] bg-[var(--warning-surface)] text-[var(--warning)]",
  error: "border-[#E8BDB7] bg-[var(--danger-surface)] text-[var(--danger)]",
};

const toneIcons: Record<StatusTone, string> = {
  neutral: "i",
  success: "✓",
  warning: "!",
  error: "!",
};

export function StatusMessage({
  children,
  tone = "neutral",
  className,
  action,
}: {
  children: ReactNode;
  tone?: StatusTone;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm leading-5",
        toneClasses[tone],
        className,
      )}
    >
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-current text-[11px] font-bold">
        {toneIcons[tone]}
      </span>
      <div className="min-w-0 flex-1">
        <div>{children}</div>
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  );
}
