"use client";

import { Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setAdminTheme } from "@/app/theme-action";
import { Button } from "@/components/ui/button";
import type { AdminTheme } from "@/lib/theme";

export function ThemeToggle({ theme }: { theme: AdminTheme }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <Button
      variant="outline"
      size="icon"
      disabled={pending}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      onClick={() =>
        start(async () => {
          await setAdminTheme(next);
          router.refresh();
        })
      }
    >
      {theme === "dark" ? <Sun /> : <Moon />}
    </Button>
  );
}
