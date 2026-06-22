# apprise-go-cf

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Fermium/apprise-go-cf)

A tiny **Cloudflare Worker** that exposes [apprise-go](https://github.com/unraid/apprise-go)
— compiled to `GOOS=js GOARCH=wasm` — as an [apprise-api](https://github.com/caronc/apprise-api)-shaped
notification sidecar. Telegram, Slack, Discord, Teams, ntfy and ~170 other
services behind one `POST /notify`, running **inside Cloudflare with no external
host and no Python runtime**.

Built to back rule-based notifications (sideband-website #22): the website's pgmq
drain renders a title/body and POSTs it here over a **private service binding**;
this Worker fans it out to the channels named in each rule's apprise URLs.

## Why this exists

`apprise` (Python) needs a sidecar container — and on a Cloudflare-Workers deploy
there's nowhere private to run one. `apprise-go` is a pure-Go port, and Go's
`js/wasm` target bridges `net/http` to the host `fetch`, so the whole thing runs
as a normal Worker. No container, no egress to a third party, channel config stays
as plain apprise URL strings.

## API

| Route | |
|---|---|
| `POST /notify` | `{ "urls": ["tgram://<bot>/<chat>", "slack://…"], "title": "…", "body": "…" }` → `{ ok, count }`. Guarded by `x-notify-secret` when `NOTIFY_SECRET` is set. |
| `GET /schemas` | `{ schemas: [...] }` — URL schemas this build supports |
| `GET /health` | `{ ok: true }` — no wasm boot, no auth |

```bash
curl -sX POST http://localhost:8787/notify \
  -H 'content-type: application/json' \
  -H 'x-notify-secret: dev-secret' \
  -d '{"urls":["tgram://123:ABC/456"],"title":"hi","body":"from apprise-go-cf"}'
```

## Layout

```
shim/main.go      Go shim: registers globalThis.appriseNotify / appriseSchemas, blocks on select{}
src/index.js      the Worker: boots the wasm once per isolate, serves /notify /schemas /health
src/apprise.wasm  generated — apprise-go + shim (gitignored, built by CI / build:wasm)
src/wasm_exec.js  generated — Go's glue, version-matched to the wasm (gitignored)
scripts/build-wasm.sh   GOOS=js GOARCH=wasm build + copies matching wasm_exec.js
test/node-smoke.mjs     boots the wasm under Node and round-trips a real send
```

## Develop

Requires Go (for the wasm) and Node.

```bash
npm install
npm run build:wasm      # GOOS=js GOARCH=wasm -> src/apprise.wasm + src/wasm_exec.js
npm run test:node       # round-trips a real apprise json:// send through fetch
npm run dev             # wrangler dev --local (workerd)
```

### The one Go/Node gotcha

Go's `js/wasm` `net/http` **disables its `fetch()` path when it detects Node**
(`process.argv0` starting with `node`) and uses a fake socket network for its own
tests — see [go.dev/issue/57613](https://go.dev/issue/57613). Cloudflare/workerd
has no `process`, so it uses `fetch` for real. The Node smoke test therefore runs
under `exec -a workerd node …` (see `package.json`) to take the same path.

Separately, the shim resets `http.DefaultTransport` to a zero-value
`&http.Transport{}`: the stock default carries a `DialContext`, which forces Go's
(sandbox-dead) socket transport instead of `fetch`. See [`shim/main.go`](shim/main.go).

## Deploy

The **Deploy to Cloudflare** button up top clones the repo and deploys it.
Cloudflare's build runner has no Go toolchain, so the wrangler `build.command`
(`scripts/build-wasm.sh`) bootstraps a pinned Go to compile the wasm. After the
first deploy, set the secret so `/notify` is guarded:

```bash
wrangler secret put NOTIFY_SECRET   # then redeploys are automatic
```

Or from a clone:

```bash
wrangler secret put NOTIFY_SECRET
wrangler deploy
```

Give it **no public route** and reach it from the website Worker via a service
binding — its only client is internal, so the binding is the primary auth and
`NOTIFY_SECRET` is defence-in-depth.

```jsonc
// caller's wrangler.jsonc
"services": [{ "binding": "APPRISE", "service": "apprise-go-cf" }]
```
```js
await env.APPRISE.fetch("https://apprise/notify", {
  method: "POST",
  headers: { "content-type": "application/json", "x-notify-secret": env.NOTIFY_SECRET },
  body: JSON.stringify({ urls, title, body }),
});
```

Not affiliated with or endorsed by the upstream Apprise project.
