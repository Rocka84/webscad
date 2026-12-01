---
name: webscad-wasm-verify
description: >-
  Run headless Node.js verification against WebSCAD's bundled OpenSCAD WASM binary
  (public/openscad/openscad.js + openscad.wasm) and TypeScript utility modules.
  Use when debugging OpenSCAD parser errors, testing Customizer -o .param extraction,
  verifying -p/-P JSON presets, or validating projectUtils/Customizer logic without a browser.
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
4. **Test TypeScript helpers directly via in-memory `esbuild`**:
   - Vite bundles `esbuild` in `node_modules`. Bundle `src/services/projectUtils.ts` with `write: false, format: "esm"` and dynamically import it via a `data:text/javascript;base64,...` URL to assert against the actual source without writing scratch files.
5. **Production build & preview smoke test**:
   - Run `npm run build` (`tsc && vite build`).
   - Verify the preview server returns `HTTP 200`: `curl -s -o /dev/null -w "HTTP %{http_code}\n" http://localhost:4173/`.
