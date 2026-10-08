import { headers } from "next/headers";
import { Desk } from "@/components/desk";
import { Seal } from "@/components/seal";
import { listDemoDesk } from "@/lib/api";
import type { DemoList } from "@/lib/types";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = first(params.q);
  const status = first(params.status);
  const page = first(params.page);
  const email = (await headers()).get("x-sabbaq-email")?.trim() ?? "";

  let data: DemoList | null = null;
  let loadError = "";
  try {
    data = await listDemoDesk({ q, status, page });
  } catch (err) {
    loadError = err instanceof Error ? err.message : "Could not load demo requests";
  }

  return (
    <main className="shell">
      <header className="top">
        <div className="brand">
          <Seal />
          <div>
            <p className="wordmark">
              Sabbaq <bdi lang="ar">سبّاق</bdi>
            </p>
            <p className="product">Demo requests</p>
          </div>
        </div>
        <p className="session">
          <span>Signed in</span>
          <strong>{email || "—"}</strong>
        </p>
      </header>
      {loadError ? (
        <p className="alert banner" role="alert">
          {loadError}
        </p>
      ) : (
        <Desk data={data} q={q} status={status} />
      )}
    </main>
  );
}
