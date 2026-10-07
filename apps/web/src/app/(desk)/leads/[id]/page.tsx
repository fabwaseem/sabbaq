import { ConversationDesk } from "@/components/conversation-desk";

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConversationDesk id={id} />;
}
