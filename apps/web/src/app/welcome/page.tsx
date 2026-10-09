import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { WelcomeForm } from "./welcome-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "Set up your brokerage — Sabbaq" } };

export default function WelcomePage() {
  if (!productMode()) notFound();
  return <WelcomeForm />;
}
