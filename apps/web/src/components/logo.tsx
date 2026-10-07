import { cn } from "@/lib/utils";

export function Lockup({ className }: { className?: string }) {
  const frame = cn("sb-logo sb-no-flip h-7 w-auto max-w-none", className);
  return (
    <span className="inline-flex items-center">
      <img src="/brand/sabbaq_primary_transparent.svg" alt="Sabbaq" className={cn(frame, "sb-logo--ltr-light")} />
      <img src="/brand/sabbaq_primary_transparent-dark.svg" alt="" className={cn(frame, "sb-logo--ltr-dark")} />
      <img src="/brand/sabbaq_arabic-first_transparent.svg" alt="سبّاق" className={cn(frame, "sb-logo--rtl-light")} />
      <img src="/brand/sabbaq_arabic-first_transparent-dark.svg" alt="" className={cn(frame, "sb-logo--rtl-dark")} />
    </span>
  );
}

export function StackedMark({ className }: { className?: string }) {
  const frame = cn("sb-no-flip h-[88px] w-auto max-w-none", className);
  return (
    <span className="inline-flex">
      <img src="/brand/sabbaq_stacked_transparent.svg" alt="Sabbaq" className={cn(frame, "sb-theme-light")} />
      <img src="/brand/sabbaq_stacked_transparent-dark.svg" alt="" className={cn(frame, "sb-theme-dark")} />
    </span>
  );
}

export function Seal({ className }: { className?: string }) {
  const frame = cn("sb-no-flip h-12 w-12", className);
  return (
    <span className="inline-flex">
      <img src="/brand/sabbaq_seal_transparent.svg" alt="" className={cn(frame, "sb-theme-light")} />
      <img src="/brand/sabbaq_seal_transparent-dark.svg" alt="" className={cn(frame, "sb-theme-dark")} />
    </span>
  );
}
