//go:build js && wasm

// Command shim exposes apprise-go to a JavaScript host (Cloudflare Worker / Node)
// by registering global functions on `globalThis`. It is compiled to wasm with
// `GOOS=js GOARCH=wasm`. Go's net/http transport bridges to the host `fetch`, so
// the actual notification HTTP(S) calls go out through the Worker runtime.
package main

import (
	"net/http"
	"syscall/js"

	apprise "github.com/unraid/apprise-go"
)

// On GOOS=js the stock http.DefaultTransport carries a DialContext, which forces
// net/http down its socket transport — unavailable in the wasm sandbox. A
// zero-value Transport has no Dial* fields, so net/http takes the WHATWG fetch()
// path and egress rides the host runtime's fetch (Worker / Node).
//
// Since v0.3.x apprise-go clones http.DefaultTransport and sets its own
// DialContext to enforce the cto/rto timeouts, which would put every send back
// on the dead socket path. It skips that and uses http.DefaultClient as-is when
// DefaultClient.Transport is set (its documented injection point; the
// per-notification deadline still applies), so set both.
func init() {
	http.DefaultTransport = &http.Transport{}
	http.DefaultClient.Transport = &http.Transport{}
}

// notify(urls: string[], title: string, body: string) -> Promise<void>
//
// Returns a Promise because Send performs network I/O; the goroutine resolves or
// rejects it once apprise-go has POSTed to every configured target URL.
func notify(_ js.Value, args []js.Value) any {
	if len(args) < 3 {
		return rejected("notify(urls, title, body): expected 3 arguments")
	}
	jsURLs, title, body := args[0], args[1].String(), args[2].String()
	if jsURLs.Type() != js.TypeObject {
		return rejected("notify: first argument must be an array of apprise URLs")
	}
	n := jsURLs.Length()
	urls := make([]string, 0, n)
	for i := 0; i < n; i++ {
		urls = append(urls, jsURLs.Index(i).String())
	}

	executor := js.FuncOf(func(_ js.Value, p []js.Value) any {
		resolve, reject := p[0], p[1]
		go func() {
			if err := apprise.Send(urls, body, apprise.WithTitle(title)); err != nil {
				reject.Invoke(jsErr(err.Error()))
				return
			}
			resolve.Invoke(js.Undefined())
		}()
		return js.Undefined()
	})
	return promise().New(executor)
}

// schemas() -> string[]  — the apprise URL schemas this build supports.
func schemas(_ js.Value, _ []js.Value) any {
	supported := apprise.SupportedSchemas()
	arr := js.Global().Get("Array").New(len(supported))
	for i, s := range supported {
		arr.SetIndex(i, s)
	}
	return arr
}

func promise() js.Value { return js.Global().Get("Promise") }
func jsErr(msg string) js.Value {
	return js.Global().Get("Error").New(msg)
}
func rejected(msg string) js.Value {
	return promise().Call("reject", jsErr(msg))
}

func main() {
	js.Global().Set("appriseNotify", js.FuncOf(notify))
	js.Global().Set("appriseSchemas", js.FuncOf(schemas))

	// Signal readiness to the host, then block forever so the instance, its
	// goroutines and the Go scheduler stay alive across requests.
	if ready := js.Global().Get("__appriseReady"); ready.Type() == js.TypeFunction {
		ready.Invoke()
	}
	select {}
}
