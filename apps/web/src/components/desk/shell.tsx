"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Calendar,
  CreditCard,
  CalendarClock,
  Building2,
  Flag,
  Ellipsis,
  Inbox as InboxIcon,
  BarChart3,
  LineChart,
  ListChecks,
  Receipt,
  MessageCircle,
  Moon,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sun,
  Timer,
  Users,
} from "lucide-react";
import { DEFAULT_SLA_MINUTES, canPerform } from "@sabbaq/core";
import { holdDeskPage, missingProductWorkspace } from "@/lib/desk-workspace";
import { billingAttention, fill, whatsappAttention, type OnboardingErrorCode } from "@/lib/onboarding";
import { usePoll } from "@/lib/use-poll";
import type { Agent, BillingState, ConversationSummary, Settings as DeskSettings } from "@/lib/types";
import { copy, sidebarAgents, sidebarPerson } from "@/lib/i18n";
import { slaOf } from "@/lib/sla";
import { cn } from "@/lib/utils";
import { workspaceInitials } from "@/lib/assistant";
import { fillNodes, Ltr } from "@/lib/ltr";
import { useProductMode } from "../product-mode";
import { usePrefs } from "../preferences";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { deskJson } from "../onboarding/onboarding-request";
import { Lockup } from "../logo";
import { btnGhost, btnPrimary } from "../ui";

const ADMIN_APP_URL = "https://admin.getsabbaq.com";

interface QueryValue {
  q: string;
  setQ: (value: string) => void;
}

const QueryContext = createContext<QueryValue>({ q: "", setQ: () => {} });
export function useDeskQuery(): QueryValue {
  return useContext(QueryContext);
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const { locale, theme, setLocale, toggleTheme } = usePrefs();
  const product = useProductMode();
  const t = copy(locale);
  const { data: session, error: sessionError } = usePoll<DeskSession>("/api/desk/session", 30000);
  const noWorkspace = missingProductWorkspace(session);
  const sessionPending = product && !session && !sessionError;
  const parked = product && (!session || noWorkspace || session.needsWorkspace === true);
  const holdPage = holdDeskPage({ product, pathname: path, session, sessionPending });
  const { data: settings } = usePoll<DeskSettings>(parked ? null : "/api/desk/settings", 4000);
  const { data: leads } = usePoll<ConversationSummary[]>(parked ? null : "/api/desk/conversations", 2500);
  const { data: agents } = usePoll<Agent[]>(parked ? null : "/api/desk/agents", 8000);
  const watchWhatsapp = product && !parked && canPerform(session ?? {}, "whatsapp");
  const { data: whatsapp } = usePoll<{ numbers?: WhatsappNumberHealth[] }>(watchWhatsapp ? "/api/desk/whatsapp/connection" : null, 60000);
  const attention = watchWhatsapp ? whatsappAttention(whatsapp?.numbers) : null;
  const { data: billing } = usePoll<BillingState>(product && !parked ? "/api/desk/billing" : null, 300000);
  const { data: banner } = usePoll<{ announcement?: { body: string } | null }>(parked ? null : `/api/desk/announcements?locale=${locale}`, 60000);
  const billingAlert = product && !parked ? billingAttention(billing) : null;
  const [q, setQ] = useState("");
  const [shadowBusy, setShadowBusy] = useState(false);
  const [shadowError, setShadowError] = useState<OnboardingErrorCode | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const tab = search.get("tab");

  useEffect(() => {
    setShadowError(null);
    setMenuOpen(false);
  }, [path]);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointer(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const counts = useMemo(() => {
    const rows = leads ?? [];
    const minutes = settings?.slaMinutes ?? DEFAULT_SLA_MINUTES;
    const attention = rows.filter((lead) => {
      const state = slaOf({ ...lead, slaMinutes: minutes, shadowMode: settings?.shadowMode }).state;
      return state === "live" || state === "at-risk" || state === "breached";
    }).length;
    const booked = rows.filter((lead) => lead.status === "viewing_booked" || lead.viewing?.status === "confirmed").length;
    return { attention, total: rows.length, booked };
  }, [leads, settings]);

  const name = settings?.brokerageName?.trim() ?? "";
  const section = sectionLabel(path, tab, t);
  const person = sidebarPerson(session, session?.membership);
  const agentLine = sidebarAgents(agents ? agents.length : null, locale, session);

  useEffect(() => {
    document.title = name ? `${name} · ${section} — Sabbaq` : "Sabbaq";
  }, [name, section]);

  useEffect(() => {
    if (product && session?.needsWorkspace) router.replace("/welcome");
  }, [product, session?.needsWorkspace, router]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("desk-search")?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function toggleShadow() {
    if (!settings || shadowBusy) return;
    setShadowBusy(true);
    setShadowError(null);
    const result = await deskJson<DeskSettings>("/api/desk/settings", "PUT", { shadowMode: !settings.shadowMode });
    if (!result.ok) setShadowError(result.error.code);
    setShadowBusy(false);
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function signOutEverywhere() {
    await fetch("/api/desk/auth/revoke", { method: "POST" });
    await logout();
  }

  async function exitImpersonation() {
    await fetch("/api/desk/auth/impersonate/exit", { method: "POST" }).catch(() => undefined);
    await logout();
  }

  const showBilling = !product || canPerform(session ?? {}, "billing");
  const showUsers = product && canPerform(session ?? {}, "users");
  const showSettings = !product || canPerform(session ?? {}, "settings");
  const links = [
    { href: "/", id: "inbox", label: t.inbox, icon: InboxIcon, count: counts.attention, live: counts.attention > 0 },
    { href: "/conversations", id: "conversations", label: t.conversations, icon: MessageCircle, count: counts.total, live: false },
    { href: "/simulator", id: "simulator", label: t.simulator, icon: Smartphone, count: 0, live: false },
    { href: "/?tab=booked", id: "viewings", label: t.viewings, icon: Calendar, count: counts.booked, live: false },
    { href: "/viewings", id: "today", label: t.todaysViewings, icon: CalendarClock, count: 0, live: false },
    { href: "/settings#agents", id: "agents", label: t.agents, icon: Users, count: 0, live: false },
    { href: "/metrics", id: "leak", label: t.leak, icon: LineChart, count: 0, live: false },
    { href: "/reports", id: "weekly", label: t.weeklyReport, icon: BarChart3, count: 0, live: false },
    { href: "/reports/agents", id: "agentReply", label: t.agentReply, icon: Timer, count: 0, live: false },
    { href: "/costs", id: "costs", label: t.costsTitle, icon: Receipt, count: 0, live: false },
  ].filter(
    (link) =>
      !(product && link.id === "simulator") &&
      !(link.id === "costs" && !showBilling) &&
!((link.id === "agents" || link.id === "leak" || link.id === "weekly" || link.id === "agentReply") && !showSettings),
  );

  function active(id: string) {
    if (id === "inbox") return path === "/" && tab !== "booked";
    if (id === "viewings") return path === "/" && tab === "booked";
    if (id === "today") return path.startsWith("/viewings");
    if (id === "conversations") return path.startsWith("/conversations") || path.startsWith("/leads");
    if (id === "simulator") return path.startsWith("/simulator");
    if (id === "leak") return path.startsWith("/metrics");
    if (id === "weekly") return path === "/reports";
    if (id === "agentReply") return path.startsWith("/reports/agents");
    if (id === "costs") return path.startsWith("/costs");
    return false;
  }

  return (
    <QueryContext.Provider value={{ q, setQ }}>
      <div className="flex h-screen flex-col overflow-x-hidden bg-bg text-text lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="hidden h-screen flex-col border-e border-border bg-surface px-3.5 py-[18px] lg:flex">
          <Link href="/" className="flex items-center px-2 pb-[18px] pt-1" aria-label="Sabbaq">
            <Lockup />
          </Link>
          <WorkspaceSwitcher
            enabled={product && !parked && !session?.superadmin && !session?.impersonating}
            currentId={session?.workspaceId}
            className="mb-4 flex items-center gap-2.5 rounded-md border border-border p-2.5"
          >
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-inverse text-[11px] font-semibold text-inverse-fg">
              {name ? workspaceInitials(name) : "…"}
            </div>
            <div className="min-w-0">
              {name ? (
                <b lang={/[A-Za-z]/.test(name) ? "en" : undefined} className="block truncate text-[13px] font-semibold leading-4">
                  {name}
                </b>
              ) : noWorkspace ? (
                <b className="block truncate text-[13px] font-semibold leading-4">Sabbaq</b>
              ) : (
                <span className="block h-3.5 w-28 animate-pulse rounded bg-surface-sunken" />
              )}
              <small className="text-[11px] text-text-muted">
                {noWorkspace ? null : parked ? (
                  <span className="inline-block h-3 w-14 animate-pulse rounded bg-surface-sunken align-middle" />
                ) : (
                  agentLine
                )}
              </small>
            </div>
          </WorkspaceSwitcher>
          {noWorkspace ? null : (
            <>
              <nav className="flex flex-col gap-0.5">
                {links.map((link) => (
                  <NavLink key={link.id} {...link} on={active(link.id)} />
                ))}
              </nav>
              <div className="sb-label mb-1.5 ms-2.5 mt-[18px]">{t.workspace}</div>
              <nav className="flex flex-col gap-0.5">
                {product && showSettings ? (
                  <NavLink
                    href="/onboarding"
                    id="onboarding"
                    label={t.onboarding.sectionLabel}
                    icon={ListChecks}
                    count={0}
                    live={false}
                    on={path.startsWith("/onboarding")}
                  />
                ) : null}
                {showSettings ? (
                  <NavLink href="/settings" id="settings" label={t.settings} icon={Settings} count={0} live={false} on={path.startsWith("/settings")} />
                ) : null}
                {product ? null : (
                  <NavLink href="/pilot" id="pilot" label={t.pilot} icon={Flag} count={0} live={false} on={path.startsWith("/pilot")} />
                )}
                {showUsers ? (
                  <NavLink href="/users" id="users" label={t.people} icon={Users} count={0} live={false} on={path.startsWith("/users")} />
                ) : null}
                {product && showBilling ? (
                  <NavLink
                    href="/billing"
                    id="billing"
                    label={t.onboarding.billing.pageTitle}
                    icon={CreditCard}
                    count={0}
                    live={false}
                    on={path.startsWith("/billing")}
                  />
                ) : null}
              </nav>
            </>
          )}
          <div className="mt-auto flex items-center gap-2.5 border-t border-border px-2.5 pt-3">
            <div className="grid h-8 w-8 place-items-center rounded-full border border-border bg-surface-sunken text-[12px] font-semibold">
              {workspaceInitials(person || "")}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-medium" dir={person?.includes("@") ? "ltr" : undefined}>
                {person ? <bdi>{person}</bdi> : settings || session ? null : "…"}
              </div>
              <button type="button" onClick={() => void logout()} className="text-[11.5px] text-text-muted hover:text-text">
                {t.signOut}
              </button>
              {product ? (
                <button type="button" onClick={() => void signOutEverywhere()} className="block text-[11.5px] text-text-muted hover:text-text">
                  Sign out everywhere
                </button>
              ) : null}
            </div>
          </div>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-3 border-b border-border bg-surface px-4 py-3 lg:hidden">
            <span className="shrink-0">
              <Lockup />
            </span>
            <nav className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {(noWorkspace ? [] : links).map((link) => (
                <Link key={link.id} href={link.href} className={cn("shrink-0 rounded-md px-2 py-1 text-sm", active(link.id) ? "bg-surface-sunken font-medium" : "text-text-muted")}>
                  {link.label}
                </Link>
              ))}
            </nav>
          </div>
          {product && session?.impersonating ? (
            <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 bg-inverse px-4 py-2 text-[13px] text-inverse-fg sm:px-5">
              <span className="font-medium">
                {session.viewOnly ? t.viewingReadOnly.replace("{name}", name || session.workspaceId || "") : t.viewingAs.replace("{name}", name || session.workspaceId || "")}
              </span>
              <span className="opacity-75">{t.viewingEnds}</span>
              <button
                type="button"
                onClick={() => void exitImpersonation()}
                className="ms-auto rounded-md border border-current px-2.5 py-0.5 font-medium hover:opacity-80"
              >
                {t.exitView}
              </button>
            </div>
          ) : null}
          {attention && !path.startsWith("/onboarding/whatsapp") ? (
            <div
              role={attention.state === "broken" ? "alert" : "status"}
              className={cn(
                "flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 text-[13px] sm:px-5",
                attention.state === "broken" ? "bg-danger-tint text-danger" : "bg-accent-tint text-text",
              )}
            >
              <span>
                {fillNodes(
                  attention.state === "broken"
                    ? attention.number
                      ? t.onboarding.whatsapp.bannerBrokenNamed
                      : t.onboarding.whatsapp.bannerBroken
                    : attention.number
                      ? t.onboarding.whatsapp.bannerExpiringNamed
                      : t.onboarding.whatsapp.bannerExpiring,
                  { number: <Ltr>{attention.number ?? ""}</Ltr>, days: Math.max(attention.daysLeft ?? 0, 1) },
                )}
              </span>
              <Link href="/onboarding/whatsapp" className="ms-auto font-medium underline underline-offset-2">
                {t.onboarding.whatsapp.bannerAction}
              </Link>
            </div>
          ) : null}
          {billing?.status === "trialing" && billing.cap != null && (billing.usage ?? 0) >= billing.cap ? (
            <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-4 py-2 text-[13px] sm:px-5">
              <span>{t.onboarding.billing.trialCapReached}</span>
              <Link href="/billing" className="ms-auto font-medium underline underline-offset-2">
                {t.onboarding.billing.trialBannerAction}
              </Link>
            </div>
          ) : null}
          {billing?.status === "trialing" && billing.trialDaysLeft != null && !path.startsWith("/onboarding/billing") ? (
            <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-4 py-2 text-[13px] sm:px-5">
              <span>{fill(t.onboarding.billing.trialBanner, { days: billing.trialDaysLeft })}</span>
              <Link href="/onboarding/billing" className="ms-auto font-medium underline underline-offset-2">
                {t.onboarding.billing.trialBannerAction}
              </Link>
            </div>
          ) : null}
          {billingAlert && !path.startsWith("/billing") ? (
            <div role="alert" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-danger-tint px-4 py-2 text-[13px] text-danger sm:px-5">
              <span>
                {billingAlert.kind === "grace"
                  ? fill(t.onboarding.billing.pastDueGrace, {
                      date: billingAlert.until.toLocaleDateString(locale === "ar" ? "ar-AE" : "en-GB", { day: "numeric", month: "long" }),
                    })
                  : t.onboarding.billing.pastDueForced}
              </span>
              {canPerform(session ?? {}, "billing") ? (
                <Link href="/billing" className="ms-auto font-medium underline underline-offset-2">
                  {t.onboarding.billing.bannerAction}
                </Link>
              ) : null}
            </div>
          ) : null}
          <header className="sb-app-header flex h-[60px] min-w-0 shrink-0 items-center gap-2 border-b border-border bg-bg px-4 sm:px-5">
            <h1 className="min-w-0 flex-1 truncate text-[18px] font-semibold leading-[26px] tracking-[-0.01em] md:flex-none">
              {name ? (
                <>
                  <span lang={/[A-Za-z]/.test(name) ? "en" : undefined}>{name}</span>{" "}
                  <span className="font-medium text-text-muted">· {section}</span>
                </>
              ) : noWorkspace ? (
                section
              ) : (
                <span className="inline-block h-5 w-32 max-w-full animate-pulse rounded bg-surface-sunken align-middle sm:w-56" />
              )}
            </h1>
            <div className="hidden min-w-0 flex-1 md:block" />
            <label className="hidden h-9 min-w-38 max-w-[200px] flex-1 items-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-text-subtle xl:flex">
              <Search className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
              <input
                id="desk-search"
                value={q}
                onChange={(event) => {
                  setQ(event.target.value);
                  if (path !== "/") router.push(tab ? `/?tab=${tab}` : "/");
                }}
                placeholder={t.search}
                className="w-full min-w-0 bg-transparent text-[13px] text-text outline-hidden placeholder:text-text-subtle"
              />
              <kbd className="ms-auto hidden shrink-0 rounded border border-border px-1 font-mono text-[10.5px] text-text-muted 2xl:inline">⌘K</kbd>
            </label>
            <div className="flex shrink-0 items-center rounded-md border border-border p-0.5 text-[12px] font-medium">
              <button type="button" onClick={() => setLocale("en")} className={cn("rounded px-1.5 py-0.5", locale === "en" && "bg-surface-sunken")} lang="en">
                EN
              </button>
              <button type="button" onClick={() => setLocale("ar")} className={cn("rounded px-1.5 py-0.5", locale === "ar" && "bg-surface-sunken")} lang="ar">
                ع
              </button>
            </div>
            <button type="button" onClick={toggleTheme} className={btnGhost + " h-9 w-9 shrink-0 px-0"} aria-label={theme === "dark" ? "light" : "dark"}>
              {theme === "dark" ? <Sun className="h-4 w-4" strokeWidth={1.75} /> : <Moon className="h-4 w-4" strokeWidth={1.75} />}
            </button>
            <button
              type="button"
              onClick={() => void toggleShadow()}
              disabled={!showSettings || shadowBusy}
              aria-busy={shadowBusy}
              aria-pressed={Boolean(settings?.shadowMode)}
              className="hidden shrink-0 items-center gap-2 whitespace-nowrap text-[13px] text-text-muted disabled:cursor-default disabled:opacity-70 md:flex"
            >
              <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition duration-fast", settings?.shadowMode ? "bg-accent" : "bg-border-strong")}>
                <span className={cn("absolute top-0.5 h-3.5 w-3.5 rounded-full bg-surface transition duration-fast", settings?.shadowMode ? "inset-s-4" : "inset-s-0.5")} />
              </span>
              <span>{t.shadow}</span>
            </button>
            {path === "/" && !product ? (
              <Link href="/simulator" className={cn(btnPrimary, "hidden shrink-0 whitespace-nowrap px-3 md:inline-flex")}>
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                {t.newLead}
              </Link>
            ) : null}
            <div className="relative shrink-0 md:hidden" ref={menuRef}>
              <button
                type="button"
                className={btnGhost + " h-9 w-9 px-0"}
                aria-label={t.more}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((open) => !open)}
              >
                <Ellipsis className="h-4 w-4" strokeWidth={1.75} />
              </button>
              {menuOpen ? (
                <div role="menu" className="absolute inset-e-0 z-30 mt-1 w-56 rounded-lg border border-border bg-surface-raised p-1.5 shadow-md">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={Boolean(settings?.shadowMode)}
                    disabled={!showSettings || shadowBusy}
                    onClick={() => void toggleShadow()}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-start text-[13px] text-text disabled:opacity-70"
                  >
                    <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full transition duration-fast", settings?.shadowMode ? "bg-accent" : "bg-border-strong")}>
                      <span className={cn("absolute top-0.5 h-3.5 w-3.5 rounded-full bg-surface transition duration-fast", settings?.shadowMode ? "inset-s-4" : "inset-s-0.5")} />
                    </span>
                    {t.shadow}
                  </button>
                  {path === "/" && !product ? (
                    <Link
                      href="/simulator"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-[13px] font-medium text-text"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                      {t.newLead}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          </header>
          {banner?.announcement?.body ? (
            <div className="border-b border-border bg-surface-sunken px-5 py-2 text-[13px]">{banner.announcement.body}</div>
          ) : null}
          {shadowError ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-danger-tint px-5 py-2 text-[13px] text-danger">
              <span>{t.onboarding.errors[shadowError]}</span>
              {product && (shadowError === "golive_blocked" || shadowError === "billing_required") ? (
                <Link href="/onboarding/golive" className="font-medium underline underline-offset-2">
                  {t.onboarding.steps.golive}
                </Link>
              ) : null}
              <button type="button" className="ms-auto font-medium" onClick={() => setShadowError(null)} aria-label={t.onboarding.golive.dismiss}>
                ×
              </button>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-hidden">
            {holdPage ? (
              noWorkspace ? (
                <p className="px-5 py-8 text-sm text-text-muted">
                  {t.noWorkspaceBefore}
                  <a href={ADMIN_APP_URL} className="font-medium text-text underline underline-offset-2">
                    {ADMIN_APP_URL.replace(/^https?:\/\//, "")}
                  </a>
                  {t.noWorkspaceAfter}
                </p>
              ) : null
            ) : (
              children
            )}
          </div>
        </div>
      </div>
    </QueryContext.Provider>
  );
}

function NavLink({
  href,
  label,
  icon: Icon,
  count,
  live,
  on,
}: {
  href: string;
  id: string;
  label: string;
  icon: typeof InboxIcon;
  count: number;
  live: boolean;
  on: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-text-muted transition duration-fast ease-standard hover:bg-surface-sunken hover:text-text",
        on && "bg-surface-sunken font-medium text-text",
      )}
    >
      {on ? <span className="absolute inset-y-2 -inset-s-3.5 w-[3px] rounded-e-[3px] bg-accent" /> : null}
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
      <span className="truncate">{label}</span>
      {count > 0 ? (
        <span
          className={cn(
            "ms-auto rounded-full px-1.5 font-mono text-[11px] tabular-nums",
            on || live ? "bg-accent font-semibold text-accent-fg" : "bg-surface-sunken text-text-muted",
          )}
        >
          {count}
        </span>
      ) : null}
    </Link>
  );
}

interface WhatsappNumberHealth {
  tokenStatus?: string;
  daysLeft?: number | null;
  label?: string | null;
  displayNumber?: string | null;
}

interface DeskSession {
  superadmin: boolean;
  role?: string;
  displayName?: string | null;
  name?: string | null;
  email?: string;
  membership?: { displayName?: string | null; name?: string | null; email?: string | null } | null;
  workspaceId?: string;
  impersonating?: boolean;
  viewOnly?: boolean;
  needsWorkspace?: boolean;
}

function sectionLabel(path: string, tab: string | null, t: ReturnType<typeof copy>): string {
  if (path.startsWith("/conversations") || path.startsWith("/leads")) return t.sectionConversations;
  if (path.startsWith("/simulator")) return t.sectionSimulator;
  if (path.startsWith("/metrics")) return t.sectionLeak;
  if (path.startsWith("/reports/agents")) return t.agentReply;
  if (path.startsWith("/reports")) return t.weeklyReport;
  if (path.startsWith("/viewings")) return t.todaysViewings;
  if (path.startsWith("/costs")) return t.costsTitle;
  if (path.startsWith("/settings")) return t.sectionSettings;
  if (path.startsWith("/pilot")) return t.sectionPilot;
  if (path.startsWith("/users")) return t.people;
  if (path.startsWith("/onboarding")) return t.onboarding.sectionLabel;
  if (tab === "booked") return t.viewings;
  return t.sectionLeads;
}
