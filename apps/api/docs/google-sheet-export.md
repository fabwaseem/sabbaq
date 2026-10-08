# Lead export to a Google Sheet

The desk can POST a JSON lead to an https URL when the lead is qualified or handed off, and again when a viewing is confirmed. The brokerage owns the Sheet. This app does not sign in to Google.

## What we send

Each POST is a JSON body:

`event`, `eventId`, `sentAt`, `phone`, `name`, `language`, `intent`, `area`, `bedrooms`, `budgetMinAed`, `budgetMaxAed`, `timeline`, `financing`, `purpose`, `agent`, `status`, `viewingTime`, `listingRefs`, `conversationLink`, `createdAt`, `updatedAt`.

`eventId` is a unique id for this delivery. `sentAt` is the UTC time the desk signed the body. Both are inside the signed JSON. The phone number and the lead's name are included.

`event` is `qualified` or `viewing_confirmed`.

If the workspace has a shared secret, the body is signed with HMAC-SHA256. The hex digest is sent two ways, because a Google Apps Script web app cannot read custom headers:

- Header `X-Awwal-Signature: sha256=<hex>`
- Query parameter `sig=<hex>`

The signature is of the raw JSON body only. A failed delivery is retried up to three times and never blocks the WhatsApp reply. Settings shows `delivered` or `failed` with a reason category (`blocked`, `network`, `http`, or `redirect`). It does not show the upstream status code.

An Apps Script web app answers the POST with a 302 to `script.googleusercontent.com` after the script has run. That 302 or 303 from `script.google.com` counts as delivered and is not followed. Any other redirect is checked again, for at most two hops. Loopback, private, link-local, and literal IP addresses are rejected when the URL is saved and again before every send.

## Setup

1. Create a Google Sheet in the brokerage account.
2. Extensions → Apps Script. Paste the script below.
3. Project settings → Script properties. Add `AWWAL_EXPORT_SECRET` with the same secret you save in Settings. Leave it empty only if Settings has no secret.
4. Deploy → New deployment → Web app. Execute as **Me**. Who has access: **Anyone**.
5. Copy the web app URL (`https://script.google.com/macros/s/.../exec`) into Settings → Lead export URL, and save the same secret.

Redeploy the web app after you change the script. A new deployment URL must be pasted into Settings again.

## Script

```javascript
function doPost(e) {
  var secret = PropertiesService.getScriptProperties().getProperty("AWWAL_EXPORT_SECRET") || "";
  var body = e.postData && e.postData.contents ? e.postData.contents : "";
  var provided = e.parameter && e.parameter.sig ? String(e.parameter.sig) : "";
  if (secret) {
    var bytes = Utilities.computeHmacSha256Signature(body, secret);
    var hex = bytes
      .map(function (b) {
        var v = (b + 256) % 256;
        return ("0" + v.toString(16)).slice(-2);
      })
      .join("");
    if (hex !== provided) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false }))
        .setMimeType(ContentService.MimeType.JSON);
    }
  }
  var data = JSON.parse(body);
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "event",
      "eventId",
      "sentAt",
      "phone",
      "name",
      "language",
      "intent",
      "area",
      "bedrooms",
      "budgetMinAed",
      "budgetMaxAed",
      "timeline",
      "financing",
      "purpose",
      "agent",
      "status",
      "viewingTime",
      "listingRefs",
      "conversationLink",
      "createdAt",
      "updatedAt",
    ]);
  }
  var refs = Array.isArray(data.listingRefs) ? data.listingRefs.join(";") : "";
  sheet.appendRow([
    data.event,
    data.eventId,
    data.sentAt,
    data.phone,
    data.name,
    data.language,
    data.intent,
    data.area,
    data.bedrooms,
    data.budgetMinAed,
    data.budgetMaxAed,
    data.timeline,
    data.financing,
    data.purpose,
    data.agent,
    data.status,
    data.viewingTime,
    refs,
    data.conversationLink,
    data.createdAt,
    data.updatedAt,
  ]);
  return ContentService.createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}
```
