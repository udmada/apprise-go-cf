// Smoke test: prove the apprise-go wasm round-trips a real send through the host
// `fetch`, the same mechanism a Cloudflare Worker uses. We boot the wasm exactly
// as the Worker does, stand up a local HTTP listener, and fire an apprise
// `json://` notification at it, asserting the bytes actually arrive.
//
// Run with Node's built-in runner and type stripping (no tsc/tsx):
//   node --test test/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import { before, test } from "node:test";
import vm from "node:vm";

type Received = { method: string | undefined; body: string };

const here = (p: string): URL => new URL(p, import.meta.url);

// Boots the wasm the way the Worker does (src/index.ts), with one Node-only twist.
//
// Go's js/wasm net/http DISABLES its fetch() path when process.argv0 starts with
// "node" (go.dev/issue/57613); it reads that once, at package init. workerd has
// no `process`, so production always uses fetch. process.argv0 can't be
// redefined, so while Go initialises we expose a stand-in `process` whose argv0
// is "workerd", then restore the real one.
async function bootWasm(): Promise<void> {
  // Go's glue is a classic script that assigns globalThis.Go.
  vm.runInThisContext(readFileSync(here("../src/wasm_exec.js"), "utf8"), {
    filename: "wasm_exec.js",
  });

  const realProcess = globalThis.process;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Object.create returns any; the prototype is the real process
  const standIn = Object.create(realProcess, {
    argv0: { value: "workerd" },
  }) as NodeJS.Process;
  globalThis.process = standIn;
  try {
    const go = new Go();
    const ready = new Promise<void>((resolve) => {
      globalThis.__appriseReady = resolve;
    });
    const { instance } = await WebAssembly.instantiate(
      readFileSync(here("../src/apprise.wasm")),
      go.importObject,
    );
    void go.run(instance); // never resolves: main() blocks on select{}
    await ready;
  } finally {
    globalThis.process = realProcess;
  }
}

// A one-shot local listener that captures whatever apprise-go POSTs.
function listen(): Promise<{ url: string; received: Promise<Received>; server: http.Server }> {
  return new Promise((resolveListening) => {
    let resolveReceived: (r: Received) => void = () => {};
    const received = new Promise<Received>((r) => {
      resolveReceived = r;
    });
    const srv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
      });
      req.on("end", () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{}");
        resolveReceived({ method: req.method, body });
      });
    });
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      if (address === null || typeof address === "string") {
        throw new Error(`unexpected listener address: ${String(address)}`);
      }
      const { port } = address;
      resolveListening({ url: `json://127.0.0.1:${port}/hook`, received, server: srv });
    });
  });
}

before(bootWasm);

void test("supports the expected URL schemas", () => {
  const schemas = appriseSchemas();
  for (const wanted of ["tgram", "slack", "discord", "workflows", "json", "ntfy", "pover"]) {
    assert.ok(schemas.includes(wanted), `missing schema ${wanted}`);
  }
});

void test("a send round-trips through fetch to a real listener", { timeout: 15_000 }, async (t) => {
  const { url, received, server } = await listen();
  // Close even when the send fails, or the open listener keeps the run alive.
  t.after(() => server.close());
  await appriseNotify([url], "apprise-go-cf smoke", "hello from wasm via fetch");

  const got = await received;
  assert.equal(got.method, "POST");
  assert.partialDeepStrictEqual(JSON.parse(got.body), {
    title: "apprise-go-cf smoke",
    message: "hello from wasm via fetch",
  });
});
