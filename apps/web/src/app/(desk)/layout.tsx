import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { productMode } from "@sabbaq/core";
import { Shell } from "@/components/shell";
import { brokerageTitle } from "@/lib/brand";
import { readSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = await brokerageTitle();
  return title === "Sabbaq" ? { title: { absolute: "Sabbaq" } } : { title };
}

export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  if (productMode()) {
    const jar = await cookies();
    if (!readSession(jar.get("awwal_session")?.value)) redirect("/login");
  }
  return (
    <Suspense fallback={null}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
