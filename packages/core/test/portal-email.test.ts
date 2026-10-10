import { describe, expect, it, vi } from "vitest";
import {
  htmlToText,
  inboundEmailAddress,
  INBOUND_EMAIL_MAX_BYTES,
  isPortalSource,
  normalMessageId,
  parseInboundRecipient,
  parsePortalEmail,
  portalDisplayName,
  portalIntroPlan,
  portalIntroSendAt,
  readInboundBody,
  toE164,
} from "../src";

/**
 * SYNTHETIC fixtures. The field labels follow the public shape of portal lead
 * notifications. None of these people, phones, or listings are real.
 */

const PROPERTY_FINDER = `
SYNTHETIC FIXTURE — not a real lead.

You have a new lead from Property Finder.

Contact name: Sarah Ahmed
Phone number: +971 50 123 4567
Email: sarah.ahmed@example.com
Message: I would like to know if this apartment is still available.

Listing reference: AP123456
Property type: Apartment
Location: Dubai Marina
Price: AED 1,850,000
Bedrooms: 2
Listing URL: https://www.propertyfinder.ae/en/plp/buy/apartment-for-sale-dubai-marina-example.html

Lead source: WhatsApp
`;

const BAYUT = `
SYNTHETIC FIXTURE — not a real lead.

New lead received from Bayut.com

Lead name: Mohammed Ali
Lead phone: 0501112233
Lead email: mohammed.ali@example.com
Lead message: Please call me about the villa this evening.

Property ref: BY-44521
Property type: Villa
Location: Arabian Ranches 2
Price: 3,200,000 AED
Beds: 3
Property link: https://www.bayut.com/property/details-44521.html

Enquiry type: Email
`;

const DUBIZZLE = `
SYNTHETIC FIXTURE — not a real lead.

dubizzle: someone asked about your ad.

Caller name: Fatima Noor
Phone: 00971 55 123 4567
Email address: fatima.noor@example.com
Enquiry: Is the rent negotiable?

Reference ID: DXB-889900
Category: Apartment for rent
Neighbourhood: Jumeirah Village Circle
Price: AED 95,000
Bedrooms: 1
Ad link: https://dubai.dubizzle.com/property-for-rent/residential/apartment/example/

Lead type: Phone call
`;

describe("portal email parsers", () => {
  it("reads a synthetic Property Finder lead into E.164 fields", () => {
    const parsed = parsePortalEmail({
      from: "leads@propertyfinder.ae",
      subject: "New lead from Property Finder",
      text: PROPERTY_FINDER,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.lead).toMatchObject({
      portal: "property_finder",
      confidence: "high",
      name: "Sarah Ahmed",
      phone: "+971501234567",
      email: "sarah.ahmed@example.com",
      listingRef: "AP123456",
      propertyType: "Apartment",
      location: "Dubai Marina",
      priceAed: 1850000,
      bedrooms: 2,
      leadType: "whatsapp",
    });
    expect(parsed.lead.message).toContain("still available");
    expect(parsed.lead.listingUrl).toBe(
      "https://www.propertyfinder.ae/en/plp/buy/apartment-for-sale-dubai-marina-example.html",
    );
    expect(PROPERTY_FINDER).toContain("SYNTHETIC FIXTURE");
  });

  it("reads a synthetic Bayut lead and defaults a local mobile to UAE", () => {
    const parsed = parsePortalEmail({
      from: "leads@bayut.com",
      subject: "New Lead Received | Bayut.com",
      text: BAYUT,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.lead.portal).toBe("bayut");
    expect(parsed.lead.confidence).toBe("high");
    expect(parsed.lead.phone).toBe("+971501112233");
    expect(parsed.lead.listingRef).toBe("BY-44521");
    expect(parsed.lead.priceAed).toBe(3200000);
    expect(parsed.lead.bedrooms).toBe(3);
    expect(parsed.lead.leadType).toBe("email");
    expect(parsed.lead.location).toBe("Arabian Ranches 2");
  });

  it("reads a synthetic Dubizzle call lead", () => {
    const parsed = parsePortalEmail({
      from: "leads@dubizzle.com",
      subject: "New lead on dubizzle",
      text: DUBIZZLE,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.lead.portal).toBe("dubizzle");
    expect(parsed.lead.phone).toBe("+971551234567");
    expect(parsed.lead.leadType).toBe("call");
    expect(parsed.lead.listingRef).toBe("DXB-889900");
    expect(parsed.lead.priceAed).toBe(95000);
    expect(parsed.lead.propertyType).toBe("Apartment for rent");
  });

  it("flags a generic phone match as low confidence and stores an unknown format as unparsed", () => {
    const generic = parsePortalEmail({
      subject: "Fwd: customer",
      text: "SYNTHETIC FIXTURE\nHi, this is Omar Khalid on 055 999 8877. Please reply.",
    });
    expect(generic.ok).toBe(true);
    if (generic.ok) {
      expect(generic.lead.confidence).toBe("low");
      expect(generic.lead.portal).toBe("unknown");
      expect(generic.lead.phone).toBe("+971559998877");
      expect(generic.lead.name).toBeNull();
    }
    const unknown = parsePortalEmail({
      subject: "Newsletter",
      text: "SYNTHETIC FIXTURE\nNo phone and no lead fields in this message.",
    });
    expect(unknown).toEqual({ ok: false, reason: "unparsed" });
  });

  it("does not request links while turning HTML into text", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const text = htmlToText(
      '<p>Name: Nora</p><img src="https://evil.example/pixel.png"><a href="https://www.bayut.com/property/details-1.html">Listing</a><script>fetch("https://evil.example")</script>',
    );
    expect(text).toContain("Nora");
    expect(text).toContain("https://www.bayut.com/property/details-1.html");
    expect(text).not.toContain("pixel.png");
    expect(text).not.toContain("<script");
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    const parsed = parsePortalEmail({
      from: "leads@bayut.com",
      text: `${text}\nPhone: +971501110000`,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.lead.listingUrl).toBe("https://www.bayut.com/property/details-1.html");
  });
});

describe("inbound envelope", () => {
  it("drops attachments and keeps the text part", () => {
    const raw = [
      "From: leads@propertyfinder.ae",
      "To: leads+gulf-homes-abc123def456@in.getsabbaq.com",
      "Subject: New lead from Property Finder",
      "Message-ID: <synthetic-1@propertyfinder.ae>",
      "Content-Type: multipart/mixed; boundary=bound",
      "",
      "--bound",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Contact name: Sarah Ahmed",
      "Phone number: +971501234567",
      "--bound",
      "Content-Type: application/pdf",
      'Content-Disposition: attachment; filename="brochure.pdf"',
      "",
      "%PDF-1.4 synthetic bytes",
      "--bound--",
      "",
    ].join("\r\n");
    const envelope = readInboundBody(raw, "message/rfc822");
    expect("error" in envelope).toBe(false);
    if ("error" in envelope) return;
    expect(envelope.strippedAttachments).toBe(1);
    expect(envelope.text).toContain("Sarah Ahmed");
    expect(envelope.text).not.toContain("%PDF");
    expect(envelope.messageId).toBe("synthetic-1@propertyfinder.ae");
    expect(envelope.to).toEqual(["leads+gulf-homes-abc123def456@in.getsabbaq.com"]);
    expect(normalMessageId("<Synthetic-1@propertyfinder.ae>")).toBe(envelope.messageId);
  });

  it("reads a Resend-shaped JSON body and ignores attachment payloads", () => {
    const body = JSON.stringify({
      type: "email.received",
      data: {
        from: "leads@bayut.com",
        to: ["leads+palm-abc123def456@in.getsabbaq.com"],
        subject: "New Lead Received | Bayut.com",
        message_id: "<bayut-1@bayut.com>",
        text: "Lead name: Mohammed Ali\nLead phone: +971501112233",
        attachments: [{ id: "file_1", filename: "photo.jpg", download_url: "https://files.example/photo.jpg" }],
        workspaceId: "another-tenant",
      },
    });
    const envelope = readInboundBody(body, "application/json");
    expect("error" in envelope).toBe(false);
    if ("error" in envelope) return;
    expect(envelope.messageId).toBe("bayut-1@bayut.com");
    expect(envelope.strippedAttachments).toBe(1);
    expect(envelope.text).not.toContain("download_url");
    expect(envelope.text).not.toContain("another-tenant");
    expect(JSON.stringify(envelope)).not.toContain("another-tenant");
  });

  it("refuses a body over the size cap", () => {
    const huge = `Subject: x\r\n\r\n${"a".repeat(INBOUND_EMAIL_MAX_BYTES)}`;
    expect(readInboundBody(huge, "message/rfc822")).toEqual({ error: "too_large" });
  });
});

describe("inbound address and first-contact timing", () => {
  it("builds and parses a per-workspace address, including a hyphenated slug", () => {
    const address = inboundEmailAddress("gulf-homes", "abc123def456");
    expect(address).toBe("leads+gulf-homes-abc123def456@in.getsabbaq.com");
    expect(parseInboundRecipient(`"Leads" <${address}>`)).toEqual({ slug: "gulf-homes", token: "abc123def456" });
    expect(inboundEmailAddress("Bad Slug", "abc123def456")).toBeNull();
    expect(parseInboundRecipient("leads+gulf-homes-short@in.getsabbaq.com")).toBeNull();
    expect(parseInboundRecipient("other@example.com")).toBeNull();
  });

  it("queues a 21:30 Dubai send until 08:00 and sends at 10:00 and at 08:00", () => {
    const night = portalIntroSendAt(new Date("2026-10-10T17:30:00.000Z"));
    expect(night.deferred).toBe(true);
    expect(night.at.toISOString()).toBe("2026-10-11T04:00:00.000Z");
    const morning = portalIntroSendAt(new Date("2026-10-10T06:00:00.000Z"));
    expect(morning.deferred).toBe(false);
    expect(morning.at.toISOString()).toBe("2026-10-10T06:00:00.000Z");
    const opening = portalIntroSendAt(new Date("2026-10-11T04:00:00.000Z"));
    expect(opening.deferred).toBe(false);
  });

  it("reuses a WhatsApp thread and does not template a lead who already replied or opted out", () => {
    expect(portalIntroPlan(null)).toBe("create_and_send");
    expect(portalIntroPlan({ optedOut: false, hasIntro: false, hasLeadReply: false })).toBe("send_intro");
    expect(portalIntroPlan({ optedOut: false, hasIntro: true, hasLeadReply: false })).toBe("attach_only");
    expect(portalIntroPlan({ optedOut: false, hasIntro: false, hasLeadReply: true })).toBe("attach_only");
    expect(portalIntroPlan({ optedOut: true, hasIntro: false, hasLeadReply: false })).toBe("skip_opt_out");
    expect(toE164("+44 20 7946 0958")).toBe("+442079460958");
    expect(toE164("not a phone")).toBeNull();
    expect(portalDisplayName("property_finder")).toBe("Property Finder");
    expect(isPortalSource("bayut")).toBe(true);
    expect(isPortalSource("whatsapp")).toBe(false);
  });
});
