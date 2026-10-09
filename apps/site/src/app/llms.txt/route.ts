import { site } from "@/lib/config";
import { llmsText } from "@/lib/llms";

export function GET() {
  return new Response(llmsText(site.siteUrl), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
