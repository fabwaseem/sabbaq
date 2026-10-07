import type { Metadata } from "next";
import { brokerageTitle } from "@/lib/brand";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await brokerageTitle() };
}

export default async function LoginPage() {
  const brokerageName = await brokerageTitle();
  return <LoginForm brokerageName={brokerageName} />;
}
