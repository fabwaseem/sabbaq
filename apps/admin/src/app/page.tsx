import { headers } from "next/headers";
import { Desk } from "@/components/desk";
import { Top } from "@/components/top";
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
      <Top section="demo" email={email} />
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
