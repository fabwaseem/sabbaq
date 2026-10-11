"use client";

import { useParams } from "next/navigation";
import { paragraphDirection } from "@sabbaq/core/bidi";
import { ConversationDesk } from "@/components/desk/conversation-desk";

export default function LeadPage() {
  const params = useParams<{ id: string }>();
  const cardDirection = (card: { body: string } | null | undefined) => (card ? paragraphDirection(card.body) : "ltr");
  return <ConversationDesk id={params.id} cardDirection={cardDirection} />;
}
