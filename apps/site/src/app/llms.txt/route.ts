import { site } from "@/lib/config";
import { llmsText } from "@/lib/llms";

export const dynamic = "force-static";

export function GET() {
  return new Response(llmsText(site.canonicalOrigin), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
