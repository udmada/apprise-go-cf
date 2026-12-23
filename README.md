# apprise-go-cf

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Fermium/apprise-go-cf)

A Cloudflare Worker that runs [apprise-go](https://github.com/unraid/apprise-go), the Go port of Apprise, compiled to WASM. Send a notification to any of 170+ services (Telegram, Slack, Discord, Pushover, ntfy, Teams via Power Automate `workflows://`, and more) with one `POST /notify`. There's no Python runtime and no separate host to keep running.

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

That covers most of the surface. Four routes total:

| Route          | What it does                                                                |
| -------------- | --------------------------------------------------------------------------- |
| `POST /notify` | send `{urls, title, body}`; guarded when `NOTIFY_SECRET` is set             |
| `GET /status`  | connection and login check, `{"ok":true,"stateless_enabled":true}`; guarded |
| `GET /schemas` | the URL schemes this build supports (`tgram`, `slack`, `discord`, ...)      |
| `GET /health`  | liveness, no auth                                                           |

Send the secret as the `x-notify-secret` header, or as the password of HTTP Basic auth (the username is ignored). If a send fails you get a `424` with the error in `details`, the way apprise-api reports it. Apprise URLs carry credentials, so any URL from the request is cut down to its scheme (`pover://***`) in error messages.

## Immich

Immich's Apprise notifications talk to the apprise-api protocol, and this Worker covers the parts Immich uses for stateless sends: `GET /status`, Basic auth and `POST /notify`. In Immich, under Administration, Settings, Notification settings, Apprise:

- **URL**: the Worker's address, e.g. `https://notifications.example.com`
- **Password**: your `NOTIFY_SECRET` (leave the username empty, or put anything)
- **Config ID**: leave empty. This Worker keeps no stored configurations, so tags don't work.

Each user then adds their own Apprise URLs in their account settings. For [Pushover](https://pushover.net), that's `pover://<user_key>@<app_token>`, optionally with `/<device>` or `/#<group_key>` targets, `?priority=high`, `?sound=<name>`, `?url=...&url_title=...`, or `?priority=emergency&interval=60&expire=3600`. For end-to-end encryption add `?key=<64 hex chars>` (generate one with `openssl rand -hex 32`) and enter the same key in the Pushover phone app (v5.0+); desktop clients can't decrypt it.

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

Go also turns its `fetch` path off when it thinks it runs under Node, which it decides by reading `process.argv0`. workerd has no `process`, so production works. The smoke test (`test/node-smoke.test.ts`, run by Node's built-in test runner) hands Go a stand-in `process` with `argv0` set to `workerd` while the wasm boots, so it takes the same path the Worker does.

## Develop

Tooling is pinned in `mise.toml` (Go, Node LTS, pnpm, hk, pkl), so [mise](https://mise.jdx.dev) is the only thing to install.

```bash
mise install && mise run install   # toolchain + pnpm deps
hk install                         # git hooks: oxfmt, oxlint, typecheck on commit; smoke test on push
mise run build:wasm   # GOOS=js GOARCH=wasm -> src/apprise.wasm (+ wasm_exec.js)
mise run typecheck    # tsc --noEmit on TypeScript 7 (builds the wasm first)
mise run lint         # oxlint, type-aware
mise run fmt          # oxfmt
mise run test         # boots the wasm and sends a real notification through fetch
mise run dev          # wrangler dev
```

The GitHub workflows and `dependabot.yml` are generated from `.github/pkl/`. Edit the pkl, then `mise run pkl:gen`; the hk pre-commit hook does this for you.

The worker is `src/index.ts`; `src/wasm_exec.js` and `src/apprise.wasm` are generated by the build. Go-injected globals are typed in `src/global.d.ts`.

---

Not affiliated with or endorsed by the upstream Apprise project.
