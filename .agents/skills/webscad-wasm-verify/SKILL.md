---
name: webscad-wasm-verify
description: >-
  Run headless Node.js verification against WebSCAD's bundled OpenSCAD WASM binary
  (public/openscad/openscad.js + openscad.wasm) and TypeScript utility/editor modules.
  Use when debugging OpenSCAD parser errors, testing Customizer -o .param extraction,
  verifying -p/-P JSON presets, testing $t animation / single-pass preview exports,
  or validating projectUtils, Customizer, CodeMirror/service
  modules, and Vite subpath builds without a browser.
---

# WebSCAD Headless WASM & Module Verification

Use this runbook to reproduce OpenSCAD compilation issues or verify changes locally in Node.js without leaving temporary files in the workspace.

## Critical Node.js Instantiation Pattern

Passing `wasmBinary` directly to `public/openscad/openscad.js` fails in Node.js (`Aborted(both async and sync fetching of the wasm failed)`). Always pre-compile with `WebAssembly.compile` and pass `instantiateWasm`:

```bash
node --input-type=module -e '
import fs from "fs";
import factory from "./public/openscad/openscad.js";

const mod = await WebAssembly.compile(fs.readFileSync("./public/openscad/openscad.wasm"));
const inst = await factory({
  noInitialRun: true,
  instantiateWasm: (imports, cb) => { WebAssembly.instantiate(mod, imports).then(cb); return {}; },
  print: (s) => console.log("OUT:", s),
  printErr: (s) => console.error("ERR:", s)
});
inst.FS.writeFile("/test.scad", "cube(10);");
console.log("RC:", inst.callMain(["/test.scad", "-o", "/out.stl", "--backend=manifold", "--enable=textmetrics"]));
'
```

Note: Each `callMain()` invocation calls `exit()`, so instantiate a fresh `factory(...)` for every CLI call (reusing the compiled `mod`).

## Common Verification Checks

1. **Inspect OpenSCAD version & CLI flags**:
   - Run `inst.callMain(["--version"])` or `inst.callMain(["--help"])` (wrap in `try { ... } catch {}` if checking `--help`).
2. **Test native Customizer parameter extraction (`-o .param`)**:
   - Mount project files recursively in `inst.FS`, write the active file to its true relative path (e.g. `/gridfinity_basic_cup.scad`), and run:
     `inst.callMain(["/gridfinity_basic_cup.scad", "-o", "/out.param", "--enable=textmetrics"])`
   - Read `JSON.parse(inst.FS.readFile("/out.param", { encoding: "utf8" })).parameters`.
   - Do **not** pass `-p`/`-P` when verifying Design Defaults; passing `-p`/`-P` overwrites `initial` in `.param`.
3. **Test OpenSCAD preset JSON compilation (`-p` / `-P`)**:
   - Write `{ fileFormatVersion: "1", parameterSets: { __webscad_active__: presetValues } }` to `/webscad_params.json`.
   - Run `inst.callMain([inPath, "-o", "/out.stl", "--backend=manifold", "--enable=textmetrics", "-p", "/webscad_params.json", "-P", "__webscad_active__"])`.
   - Verify `rc === 0`, `inst.FS.readFile("/out.stl").length > 0`, and no `Parser error` or `textmetrics` warning in `stderr`.
4. **Test TypeScript helpers & CodeMirror/service modules via `esbuild`**:
   - Vite bundles `esbuild` in `node_modules`. For simple helpers, bundle `src/services/projectUtils.ts` with `write: false, format: "esm"` and dynamically import via a `data:text/javascript;base64,...` URL without writing scratch files.
   - For CLI bundling of multi-file TypeScript modules or services reading `import.meta.env`:
     - Store temporary test harnesses only in `<appDataDir>/brain/<conversation-id>/scratch/` (never in the repository).
     - Bundle with `./node_modules/.bin/esbuild <harness.ts> --bundle --format=esm --platform=node --outfile=<harness.mjs>` (omit `--loader=ts` for `.ts` files on disk, as `esbuild` rejects `--loader=ts` outside `--stdin`). Inject env overrides via `--define:import.meta.env=globalThis.__TEST_ENV__`, and pass `--external:/home/mc/agent/openscad/public/openscad/openscad.js` when the harness imports `openscad.js`.
   - **Single-bundle rule for `@codemirror/*`**: Always bundle the test harness and the target module together in a **single** `esbuild` invocation (with `NODE_PATH=/home/mc/agent/openscad/node_modules`) so `@codemirror/state` is never loaded twice (`Unrecognized extension value ... multiple instances of @codemirror/state`). When testing `@codemirror/search` commands headlessly, include `plugin() { return null; }, root: {}` in the minimal mock view.
5. **Test `$t` / `$preview` preamble & single-pass F5 preview (`-o .csg -o .off`)**:
   - Prepend `$preview = true; $t = 0.5; ` on line 1 without a newline (mirroring `prependRuntimeSpecialVars`), then run `inst.callMain([inPath, "-o", "/out.csg", "-o", "/out.off", "--backend=manifold", "--enable=textmetrics", "-p", "/presets.json", "-P", "active"])`.
   - Verify top-level `$t` expressions (`a = 90 * $t; rotate([0, 0, a]) ...`) reflect `$t`, Customizer `-p`/`-P` values still apply, line-3 syntax errors still report `line 3`, `%`-ghost-only models still emit `/out.csg`, and templates emit zero `WARNING: Unable to parse color` lines.
6. **Production build & preview smoke test**:
   - Run `npm run build` (`tsc && vite build`).
   - When verifying GitHub Pages subpath hosting, run `VITE_GOOGLE_CLIENT_ID="test-id" VITE_BASE_PATH=/webscad/ npm run build` and inspect generated paths, then **always** finish with a default `npm run build` before restarting `npm run preview`.
   - To restart an existing `vite preview` daemon cleanly, stop the active background task via `manage_task` (`list` / `kill`) or `pkill -f "[v]ite preview --port 4173"` (never unescaped `pkill -f "vite preview..."`, which can match its own shell).
   - Verify the preview server returns `HTTP 200`: `curl -s -o /dev/null -w "HTTP %{http_code}\n" http://localhost:4173/`.
