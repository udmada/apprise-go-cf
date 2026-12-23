// Rung 1 smoke test: prove the apprise-go wasm round-trips a real send through
// the host `fetch`, the same mechanism a Cloudflare Worker uses. We boot the
// wasm exactly as the Worker does, stand up a local HTTP listener, and fire an
// apprise `json://` notification at it — asserting the bytes actually arrive.
import { readFileSync } from "node:fs";
import http from "node:http";

const here = (p) => new URL(p, import.meta.url);

// 1. Load Go's glue (classic script that assigns globalThis.Go).
// oxlint-disable-next-line no-eval -- wasm_exec.js is a classic script that must run in global scope
(0, eval)(readFileSync(here("../src/wasm_exec.js"), "utf8"));

// Go's js/wasm net/http intentionally DISABLES its fetch() path under Node (it
// sniffs process.argv0 starting with "node" and uses a fake socket network for
// its own test suite — see go.dev/issue/57613). Cloudflare Workers/workerd has
// no `process`, so it uses fetch for real. We run this harness via
// `exec -a workerd node ...` so process.argv0 is "workerd", making Go take the
// same fetch RoundTrip workerd will. Bail loudly if that wrapper was forgotten.
if (String(globalThis.process?.argv0 ?? "").startsWith("node")) {
  console.error(
    "FAIL: run via `exec -a workerd node test/node-smoke.mjs` (Go disables fetch under Node)",
  );
  process.exit(2);
}

// 2. Local listener that captures whatever apprise-go POSTs.
const received = new Promise((resolve) => {
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
      resolve({ method: req.method, headers: req.headers, body });
      srv.close();
    });
  });
  srv.listen(0, "127.0.0.1", () => (globalThis.__port = srv.address().port));
});

// 3. Boot the wasm the way the Worker will.
const go = new globalThis.Go();
const ready = new Promise((res) => (globalThis.__appriseReady = res));
const { instance } = await WebAssembly.instantiate(
  readFileSync(here("../src/apprise.wasm")),
  go.importObject,
);
go.run(instance); // runs forever; resolves __appriseReady from main()
await ready;

// 4. Inspect supported schemas (sanity: the business suspects are present).
const schemas = globalThis.appriseSchemas();
const wanted = ["tgram", "slack", "discord", "msteams", "json", "ntfy"];
console.log("supported schema count:", schemas.length);
console.log(
  "business suspects present:",
  Object.fromEntries(wanted.map((w) => [w, schemas.includes(w)])),
);

// 5. Fire a real notification at our local listener and assert it lands.
const target = `json://127.0.0.1:${globalThis.__port}/hook`;
console.log("sending ->", target);
await globalThis.appriseNotify([target], "apprise-go-cf smoke", "hello from wasm via fetch");

const got = await received;
console.log("listener received:", got.method, "bytes:", got.body.length);
console.log("payload preview:", got.body.slice(0, 200));

if (got.method !== "POST" || got.body.length === 0) {
  console.error("FAIL: no POST body reached the listener");
  process.exit(1);
}
console.log("\nRUNG1_PASS: send round-tripped through fetch");
process.exit(0);
