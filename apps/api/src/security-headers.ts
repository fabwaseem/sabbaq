export interface Header {
  key: string;
  value: string;
}

export const HSTS = "max-age=15552000; includeSubDomains";
export const REFERRER_POLICY = "strict-origin-when-cross-origin";
export const PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

/** JSON API. Nothing here is a document, a frame, or a form. */
export function apiSecurityHeaders(): Header[] {
  return [
    { key: "Strict-Transport-Security", value: HSTS },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: REFERRER_POLICY },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    {
      key: "Content-Security-Policy",
      value: "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  ];
}

export function securityHeadersMiddleware(
  _req: unknown,
  res: { setHeader(name: string, value: string): void },
  next: () => void,
): void {
  for (const header of apiSecurityHeaders()) res.setHeader(header.key, header.value);
  next();
}
