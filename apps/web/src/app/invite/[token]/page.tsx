import { googleEnabled } from "@/lib/google";
import { AcceptInviteForm } from "./accept-form";

export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AcceptInviteForm token={token} google={googleEnabled()} />;
}
