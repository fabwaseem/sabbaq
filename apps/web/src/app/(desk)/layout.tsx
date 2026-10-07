import type { Metadata } from "next";
import { Shell } from "@/components/shell";
import { brokerageTitle } from "@/lib/brand";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await brokerageTitle() };
}

export default function DeskLayout({ children }: { children: React.ReactNode }) {
  return <Shell>{children}</Shell>;
}
