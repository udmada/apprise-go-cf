// apprise-go-cf — a Cloudflare Worker that exposes apprise-go (compiled to
// GOOS=js GOARCH=wasm) as a small, apprise-api-shaped sidecar.
//
// Contract:
//   POST /notify   { "urls": ["tgram://…", "slack://…"], "title": "…", "body": "…" }
//                  -> 200 { ok:true, count } | 4xx/502 { ok:false, error }
//                  guarded by the x-notify-secret header when NOTIFY_SECRET is set.
//   GET  /schemas  -> { schemas: [...] }   the URL schemas this build supports
//   GET  /health   -> { ok:true }          no boot, no auth
//
// The Go runtime stays resident: we instantiate the wasm once per isolate and
// leave main() blocked on select{}, so its goroutines and scheduler survive
// across requests. Notification HTTP egress rides the Worker's own fetch().
import wasmModule from "./apprise.wasm";
import "./wasm_exec.js"; // defines globalThis.Go

let bootPromise;

// boot instantiates the wasm once and resolves when main() has registered the
// global entrypoints (signalled via __appriseReady). Memoised per isolate.
function boot() {
  if (!bootPromise) {
    bootPromise = (async () => {
      const go = new globalThis.Go();
      const ready = new Promise((resolve) => {
        globalThis.__appriseReady = resolve;
      });
      const instance = await WebAssembly.instantiate(wasmModule, go.importObject);
      go.run(instance); // never resolves (main blocks on select{}); do not await
      await ready;
    })();
  }
  return bootPromise;
}

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "apprise-go-cf" });
    }

    if (request.method === "GET" && url.pathname === "/schemas") {
      await boot();
      return json({ schemas: globalThis.appriseSchemas() });
    }

    if (request.method === "POST" && url.pathname === "/notify") {
      const secret = env.NOTIFY_SECRET;
      if (secret && request.headers.get("x-notify-secret") !== secret) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }

      let payload;
      try {
        payload = await request.json();
      } catch {
        return json({ ok: false, error: "invalid JSON body" }, 400);
      }

      const { urls, title = "", body = "" } = payload ?? {};
      if (!Array.isArray(urls) || urls.length === 0) {
        return json(
          { ok: false, error: "body.urls must be a non-empty array of apprise URLs" },
          400,
        );
      }

      await boot();
      try {
        await globalThis.appriseNotify(urls, String(title), String(body));
        return json({ ok: true, count: urls.length });
      } catch (e) {
        return json({ ok: false, error: String(e?.message ?? e) }, 502);
      }
    }

    return json({ ok: false, error: "not found" }, 404);
  },
};
