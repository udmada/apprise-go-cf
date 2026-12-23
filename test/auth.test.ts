import assert from "node:assert/strict";
import { test } from "node:test";

import { basicAuthPassword, isAuthorized } from "../src/auth.ts";

const basic = (userPass: string): string => `Basic ${Buffer.from(userPass).toString("base64")}`;
const headers = (init: Record<string, string>): Headers => new Headers(init);

void test("no secret configured lets everything through", () => {
  assert.equal(isAuthorized(headers({}), undefined), true);
  assert.equal(isAuthorized(headers({}), ""), true);
});

void test("x-notify-secret must match exactly", () => {
  assert.equal(isAuthorized(headers({ "x-notify-secret": "s3cret" }), "s3cret"), true);
  assert.equal(isAuthorized(headers({ "x-notify-secret": "s3cre" }), "s3cret"), false);
  assert.equal(isAuthorized(headers({ "x-notify-secret": "s3cretX" }), "s3cret"), false);
  assert.equal(isAuthorized(headers({}), "s3cret"), false);
});

void test("Basic auth checks the password and ignores the username", () => {
  assert.equal(isAuthorized(headers({ authorization: basic("immich:s3cret") }), "s3cret"), true);
  assert.equal(isAuthorized(headers({ authorization: basic(":s3cret") }), "s3cret"), true);
  assert.equal(isAuthorized(headers({ authorization: basic("immich:wrong") }), "s3cret"), false);
  // A secret in the username slot is not a password.
  assert.equal(isAuthorized(headers({ authorization: basic("s3cret:") }), "s3cret"), false);
});

void test("a password may itself contain colons", () => {
  assert.equal(basicAuthPassword(basic("u:a:b:c")), "a:b:c");
  assert.equal(isAuthorized(headers({ authorization: basic("u:a:b") }), "a:b"), true);
});

void test("malformed Authorization headers are rejected, not thrown", () => {
  for (const value of ["Bearer s3cret", "Basic", "Basic !!!", basic("no-colon"), "Basic /w=="]) {
    assert.equal(isAuthorized(headers({ authorization: value }), "s3cret"), false, value);
  }
});

void test("non-ASCII secrets compare correctly", () => {
  assert.equal(isAuthorized(headers({ authorization: basic("u:pässwörd") }), "pässwörd"), true);
  assert.equal(isAuthorized(headers({ authorization: basic("u:passwörd") }), "pässwörd"), false);
});
