// Type the `import wasmModule from "./apprise.wasm"` — wrangler bundles .wasm as a
// CompiledWasm module exporting a WebAssembly.Module. Kept in its own ambient
// (non-module) file so the wildcard declaration applies globally.
declare module "*.wasm" {
  const wasmModule: WebAssembly.Module;
  export default wasmModule;
}
