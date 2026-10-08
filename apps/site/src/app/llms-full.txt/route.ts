import { site } from "@/lib/config";
import { llmsFullText } from "@/lib/llms";

export function GET() {
  return new Response(llmsFullText(site.siteUrl), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}