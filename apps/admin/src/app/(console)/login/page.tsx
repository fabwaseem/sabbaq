import { LoginForm } from "@/app/(console)/login/login-form";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <section className="mx-auto flex max-w-sm flex-col gap-6 py-10">
      <div className="flex flex-col gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Admin</p>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-sm text-muted-foreground">Cloudflare Access already checked this browser. This password is the admin account, not a brokerage login.</p>
      </div>
      <LoginForm />
    </section>
  );
}
