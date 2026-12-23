// Request authorisation for the guarded routes.
//
// Two ways to present NOTIFY_SECRET:
//   x-notify-secret: <secret>            (this service's own header)
//   Authorization: Basic base64(user:<secret>)
// The second is what apprise-api clients such as Immich send when given a
// username/password; the username is ignored and only the password is checked.
//
// Kept free of Workers-only APIs so the Node test runner can import it.

/** True when no secret is configured, or the request carries the right one. */
export function isAuthorized(headers: Headers, secret: string | undefined): boolean {
  if (secret === undefined || secret === "") return true;

  const header = headers.get("x-notify-secret");
  if (header !== null && constantTimeEqual(header, secret)) return true;

  const password = basicAuthPassword(headers.get("authorization"));
  return password !== undefined && constantTimeEqual(password, secret);
}

/** The password half of a `Basic` Authorization header, if well-formed. */
export function basicAuthPassword(authorization: string | null): string | undefined {
  if (authorization === null) return undefined;
  const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})\s*$/i.exec(authorization);
  const encoded = match?.[1];
  if (encoded === undefined) return undefined;

  let decoded: string;
  try {
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  const colon = decoded.indexOf(":");
  return colon === -1 ? undefined : decoded.slice(colon + 1);
}

/** Compares in time that depends only on the lengths, not on where they differ. */
function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}
