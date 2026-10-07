import { createHmac, timingSafeEqual } from "crypto";
import { Injectable, Logger } from "@nestjs/common";
import { clampTitle, type Outbound } from "@awwal/core";
import { loadConfig } from "./config";

@Injectable()
export class WhatsAppService {
  private readonly log = new Logger(WhatsAppService.name);
  private readonly config = loadConfig();

  get configured(): boolean {
    return Boolean(this.config.whatsappToken && this.config.whatsappPhoneNumberId);
  }

  verify(mode?: string, token?: string): boolean {
    return mode === "subscribe" && !!token && token === this.config.whatsappVerifyToken;
  }

  signatureOk(rawBody: Buffer, header?: string): boolean {
    if (!this.config.whatsappAppSecret) return false;
    if (!header) return false;
    const expected = `sha256=${createHmac("sha256", this.config.whatsappAppSecret).update(rawBody).digest("hex")}`;
    const a = Buffer.from(expected);
    const b = Buffer.from(header);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  async send(to: string, message: Outbound): Promise<string> {
    const payload = this.payload(to, message);
    const url = `https://graph.facebook.com/${this.config.whatsappGraphVersion}/${this.config.whatsappPhoneNumberId}/messages`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.whatsappToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const json = (await response.json()) as { messages?: Array<{ id: string }>; error?: { message: string } };
    if (!response.ok) {
      this.log.error(`WhatsApp send failed: ${json.error?.message ?? response.status}`);
      throw new Error(json.error?.message ?? "WhatsApp send failed");
    }
    return json.messages?.[0]?.id ?? `wa_${Date.now()}`;
  }

  async download(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metaUrl = `https://graph.facebook.com/${this.config.whatsappGraphVersion}/${mediaId}`;
    const metaRes = await fetch(metaUrl, {
      headers: { Authorization: `Bearer ${this.config.whatsappToken}` },
    });
    const meta = (await metaRes.json()) as { url?: string; mime_type?: string; error?: { message: string } };
    if (!metaRes.ok || !meta.url) {
      throw new Error(meta.error?.message ?? "Could not fetch media metadata");
    }
    const fileRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${this.config.whatsappToken}` },
    });
    if (!fileRes.ok) throw new Error("Could not download media");
    const buffer = Buffer.from(await fileRes.arrayBuffer());
    return { buffer, mimeType: meta.mime_type ?? "audio/ogg" };
  }

  private payload(to: string, message: Outbound) {
    const recipient = to.replace(/\D/g, "");
    const base = { messaging_product: "whatsapp", recipient_type: "individual", to: recipient };
    if (message.interactive?.kind === "buttons") {
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: message.text.slice(0, 1024) },
          action: {
            buttons: message.interactive.buttons.slice(0, 3).map((button) => ({
              type: "reply",
              reply: { id: button.id.slice(0, 256), title: clampTitle(button.title, 20) },
            })),
          },
        },
      };
    }
    if (message.interactive?.kind === "list") {
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: message.text.slice(0, 1024) },
          action: {
            button: clampTitle(message.interactive.button, 20),
            sections: message.interactive.sections.map((section) => ({
              title: clampTitle(section.title, 24),
              rows: section.rows.slice(0, 10).map((row) => ({
                id: row.id.slice(0, 200),
                title: clampTitle(row.title, 24),
                description: row.description ? clampTitle(row.description, 72) : undefined,
              })),
            })),
          },
        },
      };
    }
    return { ...base, type: "text", text: { preview_url: false, body: message.text.slice(0, 4096) } };
  }
}
