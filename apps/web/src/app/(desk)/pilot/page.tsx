import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { PilotView } from "./pilot-view";

export const dynamic = "force-dynamic";

export default function PilotPage() {
  if (productMode()) notFound();
  return <PilotView />;
}
