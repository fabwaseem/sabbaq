import type { Metadata } from "next";
import { brokerageName, brokerageTitle } from "@/lib/brand";
import { googleEnabled, loginErrorCode } from "@/lib/google";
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
  const error = loginErrorCode(Array.isArray(params.error) ? params.error[0] : params.error);
  return <LoginForm brokerageName={name} notice={notice} google={googleEnabled()} initialError={error} />;
}
