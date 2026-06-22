# apprise-go-cf

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Fermium/apprise-go-cf)

A Cloudflare Worker that runs [apprise-go](https://github.com/unraid/apprise-go), the Go port of Apprise, compiled to WASM. Send a notification to any of 170+ services (Telegram, Slack, Discord, Teams, ntfy, and more) with one `POST /notify`. There's no Python runtime and no separate host to keep running.

Apprise reaches almost any notification service you'd want, but it's a Python library, so shipping it usually means running the `apprise-api` container somewhere. A Workers deployment has nowhere to put that container. apprise-go is a pure-Go port, and Go's `js/wasm` target routes `net/http` through the host `fetch`, so the whole thing runs as an ordinary Worker and sends straight from the edge.

It started as the notification fan-out for sideband-website #22, but it works as a standalone service. Point anything at it.

## Use it

```bash
curl -X POST https://your-worker.workers.dev/notify \
  -H 'content-type: application/json' \
  -H 'x-notify-secret: <secret>' \
  -d '{
    "urls": ["tgram://<bot-token>/<chat-id>", "slack://<token>"],
    "title": "Deploy finished",
    "body": "main is live"
  }'
```

`urls` is an array of [Apprise URLs](https://github.com/caronc/apprise/wiki), one per channel. `title` and `body` are optional. You get back `{"ok":true,"count":2}`.

That covers most of the surface. Three routes total:

| | |
|---|---|
| `POST /notify` | send `{urls, title, body}`; requires `x-notify-secret` when `NOTIFY_SECRET` is set |
| `GET /schemas` | the URL schemes this build supports (`tgram`, `slack`, `discord`, ...) |
| `GET /health` | liveness, no auth |

## Deploy

The button above clones the repo and deploys it. Cloudflare's builder ships Node but not Go, so the build step (`scripts/build-wasm.sh`) pulls a pinned Go toolchain to compile the wasm. Once it's up, set the secret so `/notify` is guarded:

```bash
wrangler secret put NOTIFY_SECRET
```

For production, give the Worker no public route and call it from your app over a [service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/). The binding keeps it private, and `NOTIFY_SECRET` is a second check for when you'd rather not rely on the binding alone.

```js
await env.APPRISE.fetch("https://apprise/notify", {
  method: "POST",
  headers: { "content-type": "application/json", "x-notify-secret": env.NOTIFY_SECRET },
  body: JSON.stringify({ urls, title, body }),
});
```

## How it works

The Go shim ([`shim/main.go`](shim/main.go)) registers a `notify(urls, title, body)` function on `globalThis` and parks on `select{}`, so one wasm instance stays resident per isolate and serves every request. Notifications go out over the Worker's own `fetch`.

Two things have to hold for that, and both are worth knowing if you work on the code.

Go's `js/wasm` `net/http` only uses `fetch` when the transport has no custom dialer. The stock `http.DefaultTransport` sets a `DialContext`, which sends the request down the socket path instead, and that path is dead in the sandbox. The shim resets the transport to a bare `&http.Transport{}`.

Go also turns its `fetch` path off when it thinks it runs under Node, which it decides by reading `process.argv0`. workerd has no `process`, so production works, but the Node smoke test runs as `exec -a workerd node ...` to take the same path the Worker does.

## Develop

You need Go and Node.

```bash
npm install
npm run build:wasm   # GOOS=js GOARCH=wasm -> src/apprise.wasm
npm run test:node    # boots the wasm and sends a real notification through fetch
npm run dev          # wrangler dev --local
```

---

Not affiliated with or endorsed by the upstream Apprise project.
