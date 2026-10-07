import type { Metadata } from "next";
import { brokerageName, brokerageTitle } from "@/lib/brand";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const title = await brokerageTitle("Sign in");
  return title === "Sabbaq" ? { title: { absolute: "Sabbaq" } } : { title };
}

export default async function LoginPage() {
  const name = await brokerageName();
  return <LoginForm brokerageName={name} />;
}
