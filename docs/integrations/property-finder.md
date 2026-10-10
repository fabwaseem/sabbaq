# Property Finder leads

Portal email is the supported way to take Property Finder, Bayut, and Dubizzle leads. This note records what a Property Finder lead API would require, and why it is not connected.

## What exists

[Property Finder Developer Network](https://pfdn.propertyfinder.com/) (PFDN) is the partner platform for CRMs and lead tools. Access is approved. It is not a public self-serve API an agency can turn on from Expert.

Property Finder's terms (the Qatar terms published on propertyfinder.com, clauses that cover CRM use) require an agency to identify Property Finder leads inside its CRM. An approved PFDN partner may call the API on behalf of authorised customers. An agency that is not that partner does not get a client id by signing up for Expert.

Integrators have described an OAuth client-credentials call, `POST https://auth.propertyfinder.com/auth/oauth/v1/token`, with HTTP Basic `apiKey:apiSecret`. That description comes from community write-ups, not from a public Property Finder API reference, so it is not something this repo calls.

No public, self-serve lead webhook for every Expert agency showed up in the partner docs. Many CRMs still read the lead notification email. Scrapers and unofficial endpoints are not the Property Finder API and are not used here.

## What access would need

- A PFDN partner approval for Sabbaq, or an agency that already has partner credentials and is willing to authorise Sabbaq.
- OAuth client credentials issued by Property Finder, stored per workspace, never in the repo.
- A written lead scope (list or webhook) tied to that agency's account.
- A way to tell a Property Finder lead from any other lead in the CRM, which the email path already does with `source = property_finder`.

Until that approval exists, `propertyFinderLeads()` in `packages/core/src/property-finder.ts` rejects. It does not send HTTP. Email ingestion remains the path that works without it.
