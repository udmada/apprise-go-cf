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
import "./wasm_exec.js"; // defines globalThis.Go (see src/global.d.ts)

export interface Env {
  /** When set, /notify requires a matching x-notify-secret header. */
  NOTIFY_SECRET?: string;
}

type NotifyPayload = { urls?: unknown; title?: unknown; body?: unknown };

let bootPromise: Promise<void> | undefined;

// boot instantiates the wasm once and resolves when main() has registered the
// global entrypoints (signalled via __appriseReady). Memoised per isolate.
function boot(): Promise<void> {
  if (!bootPromise) {
    bootPromise = (async (): Promise<void> => {
      const go = new Go();
      const ready = new Promise<void>((resolve) => {
        globalThis.__appriseReady = resolve;
      });
      const instance = await WebAssembly.instantiate(wasmModule, go.importObject);
      void go.run(instance); // never resolves (main blocks on select{}); do not await
      await ready;
    })();
  }
  return bootPromise;
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json" },
  });

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "apprise-go-cf" });
    }

    if (request.method === "GET" && url.pathname === "/schemas") {
      await boot();
      return json({ schemas: appriseSchemas() });
    }

    if (request.method === "POST" && url.pathname === "/notify") {
      const secret = env.NOTIFY_SECRET;
      if (
        secret !== undefined &&
        secret !== "" &&
        request.headers.get("x-notify-secret") !== secret
      ) {
        return json({ ok: false, error: "unauthorized" }, 401);
      }

      let payload: NotifyPayload;
      try {
        payload = await request.json<NotifyPayload>();
      } catch {
        return json({ ok: false, error: "invalid JSON body" }, 400);
      }

      const urls: unknown = payload?.urls;
      const title: unknown = payload?.title ?? "";
      const body: unknown = payload?.body ?? "";
      if (
        !Array.isArray(urls) ||
        urls.length === 0 ||
        !urls.every((u): u is string => typeof u === "string")
      ) {
        return json(
          { ok: false, error: "body.urls must be a non-empty array of apprise URLs" },
          400,
        );
      }
      if (typeof title !== "string" || typeof body !== "string") {
        return json({ ok: false, error: "body.title and body.body must be strings" }, 400);
      }

      await boot();
      try {
        await appriseNotify(urls, title, body);

        return json({ ok: true, count: urls.length });
      } catch (e) {
        return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 502);
      }
    }

    return json({ ok: false, error: "not found" }, 404);
  },
} satisfies ExportedHandler<Env>;
