import { redeemLink } from "@/lib/redeem-link";

export function POST(request: Request) {
  return redeemLink(request, "/v1/auth/magic/accept");
}
