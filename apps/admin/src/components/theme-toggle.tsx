"use client";

import { Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setAdminTheme } from "@/app/theme-action";
import { btnGhost } from "@/components/ui";
import type { AdminTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export function ThemeToggle({ theme }: { theme: AdminTheme }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      className={cn(btnGhost, "h-9 w-9 bg-surface px-0")}
      onClick={() =>
        start(async () => {
          await setAdminTheme(next);
          router.refresh();
        })
      }
    >
      {theme === "dark" ? <Sun className="h-4 w-4" strokeWidth={1.75} /> : <Moon className="h-4 w-4" strokeWidth={1.75} />}
    </button>
  );
}
