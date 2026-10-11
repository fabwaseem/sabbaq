import { cookies } from "next/headers";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { StackedMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/theme";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const theme = parseAdminTheme((await cookies()).get(ADMIN_THEME_COOKIE)?.value);
  return (
    <main className="relative grid min-h-screen place-items-center bg-bg px-4 py-10 text-text">
      <div className="absolute inset-e-4 top-4">
        <ThemeToggle theme={theme} />
      </div>
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-surface shadow-lg">
        <div className="flex flex-col items-center px-8 pb-2 pt-10 text-center">
          <StackedMark />
          <h1 className="mt-6 text-[28px] font-semibold leading-9 tracking-tight">Admin sign in</h1>
          <p className="mt-2 text-sm text-text-muted">Cloudflare Access already checked this browser. This password is the admin account, not a brokerage login.</p>
        </div>
        <div className="px-8 pb-8">
          <LoginForm />
        </div>
        <img src="/brand/sadu-band_light.svg" alt="" className="sb-theme-light h-3 w-full object-cover sb-no-flip" />
        <img src="/brand/sadu-band_dark.svg" alt="" className="sb-theme-dark h-3 w-full object-cover sb-no-flip" />
      </div>
    </main>
  );
}
