import assert from "node:assert/strict";
import { test } from "node:test";

import { redactUrl, redactUrls } from "../src/redact.ts";

const POVER = "pover://uQiRzpo4DXghDmr9QzzfQu27cmVRsG@azGDORePK8gMaC0QOYAMyEEuzJnyUi";

void test("keeps only the scheme of a URL", () => {
  assert.equal(redactUrl(POVER), "pover://***");
  assert.equal(redactUrl("tgram://123:abc/456?format=html"), "tgram://***");
  assert.equal(redactUrl("not a url"), "***");
});

void test("strips credentials from apprise-go's error message", () => {
  const message = `${POVER}: unexpected status: Bad Request`;
  const redacted = redactUrls(message, [POVER]);
  assert.equal(redacted, "pover://***: unexpected status: Bad Request");
  assert.ok(!redacted.includes("uQiRzpo4"));
  assert.ok(!redacted.includes("azGDORe"));
});

void test("redacts every URL, including one that prefixes another", () => {
  const short = "json://host/hook";
  const long = "json://host/hook?secret=1";
  const message = `${long} failed; ${short} failed`;
  assert.equal(redactUrls(message, [short, long]), "json://*** failed; json://*** failed");
});

void test("leaves a message without URLs untouched", () => {
  assert.equal(redactUrls("boom", [POVER]), "boom");
  assert.equal(redactUrls("boom", [""]), "boom");
});
