// Ambient types for the Go-injected globals (the .wasm import is typed in
// wasm.d.ts).
//
// Go's wasm_exec.js sets globalThis.Go; our shim (shim/main.go) then registers
// appriseNotify / appriseSchemas on globalThis and signals readiness by calling
// __appriseReady. None of these carry types of their own, so declare them here.

declare global {
  /** Provided by Go's wasm_exec.js. */
  class Go {
    importObject: WebAssembly.Imports;
    run(instance: WebAssembly.Instance): Promise<void>;
  }

  /** Registered by the Go shim once main() is ready (see shim/main.go). */
  function appriseNotify(urls: string[], title: string, body: string): Promise<void>;
  function appriseSchemas(): string[];

  /** Resolved by the Go shim's main() to signal the wasm is booted. */
  var __appriseReady: (() => void) | undefined;
}

export {};
