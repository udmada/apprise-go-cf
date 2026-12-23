// apprise-go puts the full target URL in its error messages, and apprise URLs
// carry credentials (pover://<user_key>@<token>, tgram://<bot_token>/...).
// Errors go back to the caller, and on to logs and admin UIs (Immich shows
// them), so replace every URL we were given with just its scheme.
//
// Kept free of Workers-only APIs so the Node test runner can import it.

/** "pover://user@token/dev?x=1" -> "pover://***" (anything unparseable -> "***"). */
export function redactUrl(url: string): string {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1];
  return scheme === undefined ? "***" : `${scheme}://***`;
}

/** Replaces each of `urls` that appears in `message` with its redacted form. */
export function redactUrls(message: string, urls: readonly string[]): string {
  // Longest first, so a URL that is a prefix of another doesn't leave a tail behind.
  const sorted = urls.filter((u) => u !== "").toSorted((a, b) => b.length - a.length);
  return sorted.reduce((msg, url) => msg.replaceAll(url, redactUrl(url)), message);
}
