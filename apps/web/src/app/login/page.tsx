import type { Metadata } from "next";
import { brokerageName, brokerageTitle } from "@/lib/brand";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = await brokerageTitle("Sign in");
  return title === "Sabbaq" ? { title: { absolute: "Sabbaq" } } : { title };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const name = await brokerageName();
  const params = await searchParams;
  const notice = params.notice === "enter-expired" ? "enter-expired" : undefined;
  return <LoginForm brokerageName={name} notice={notice} />;
}
