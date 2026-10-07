import type { Metadata } from "next";
import { Suspense } from "react";
import { Shell } from "@/components/shell";
import { brokerageTitle } from "@/lib/brand";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = await brokerageTitle();
  return title === "Sabbaq" ? { title: { absolute: "Sabbaq" } } : { title };
}

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
