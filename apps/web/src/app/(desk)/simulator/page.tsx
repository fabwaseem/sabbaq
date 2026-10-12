import { notFound } from "next/navigation";
import { productMode } from "@sabbaq/core";
import { Simulator } from "@/components/desk/simulator";

export const dynamic = "force-dynamic";

export default function SimulatorPage() {
  if (productMode()) notFound();
  return <Simulator />;
}
