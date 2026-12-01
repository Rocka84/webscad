# WebSCAD Workspace Rules

These rules are mandatory for all edits in this repository (`/home/mc/agent/openscad`).

## 1. OpenSCAD WASM Engine Invariants (`src/workers/openscad.worker.ts`)
- **Pre-compile once, instantiate per run**: OpenSCAD's `main()` calls `exit(0)`, aborting the Emscripten runtime. Always compile `WebAssembly.Module` once (`WebAssembly.compileStreaming` / `WebAssembly.compile`) and pass `instantiateWasm` to create a fresh lightweight instance per compile or parameter-extraction request.
- **No `-I` CLI flag**: `@kreijstal/openscad-wasm` rejects `-I` (`unrecognised option '-I'`). Instead, mount libraries in both `/libraries/<relPath>` and `/<relPath>`, and mount project files at `/<relPath>` using recursive directory creation (`ensureDirectory`).
- **Preserve real entry-point paths**: Write the active `.scad` code to `/<activeFilePath>` in Emscripten VFS (not a flat `/input.scad`) so relative `include <...>` / `use <...>` inside subdirectories resolve natively.
- **Enable safe features**: Pass `--backend=manifold` for geometry renders and `--enable=textmetrics` so modern libraries (e.g. Gridfinity Extended) work without warnings.
- **Classify `stderr` accurately**: OpenSCAD writes normal statistics (`Status: NoError`, `Vertices`, `Facets`, `Total rendering time`) and `ECHO:` to `stderr`. Only flag errors on actual `ERROR:`, `syntax error`, `parse error`, or non-zero exit codes.

## 2. Dynamic Libraries Only (User Constraint)
- **Never hardcode or statically bundle OpenSCAD libraries** (e.g. BOSL2, MCAD, Chamfers) into `public/libraries/` or the repository.
- Libraries must always be resolved dynamically on demand (`src/services/libraryResolver.ts`) or imported by the user and stored persistently in IndexedDB (`webscad_db` -> `libraries` store).

## 3. Customizer & OpenSCAD Presets (`src/components/Customizer.tsx`, `src/App.tsx`)
- **NEVER mutate `.scad` source code via regex** to apply Customizer values or profiles. Regexes across newlines corrupt `module(...)` signatures and break files.
- **Use native OpenSCAD CLI support**:
  - Extract parameter schema and true Design Defaults via `-o <file>.param --enable=textmetrics` (without `-p`/`-P`).
  - Apply active profile / slider overrides non-destructively via `-p <presets.json> -P <profileName>`.
- **Per-file companion JSON matching**: Keep OpenSCAD `fileFormatVersion: "1"` (`parameterSets`) compatibility. Resolve companion JSON per active `.scad` file (`<dir>/<name>.json` first, then root `<name>.json` fallback for `combined/<name>.scad`), and persist profile edits back to that companion JSON in IndexedDB.

## 4. Multi-File Persistence & Editor Safety
- **Use IndexedDB for project files**: Never persist multi-file folders (300+ files) in `localStorage` (~5 MB cap). Store project files in IndexedDB (`project_files`) and filter out `.git/`, `node_modules/`, and unrelated binaries via `isSupportedProjectFile`.
- **Prevent state/file desync**: Coordinate IndexedDB + `localStorage` restoration in a single initialization pass and gate `localStorage` writes on `isStorageReady`. Never assign `activeFilePath` without matching `code`.
- **Guard CodeMirror external updates (`src/components/CodeEditor.tsx`)**: Always invoke `onChange` through a `useRef` (avoid stale closures in `useEffect(..., [])`) and wrap programmatic `view.dispatch(...)` syncs with an external-sync ref + `\r\n` normalization so switching files never overwrites another file in IndexedDB.

## 5. UI & Mobile-First Ergonomics
- Keep primary actions (such as *Datei wechseln*) prominent in the top `Header` toolbar rather than hidden as tiny sub-labels; maintain touch-friendly button sizes (36–44 px) and Android safe-area insets.
- Split view defaults to stacked (`übereinander`); switching between stacked and side-by-side must preserve React DOM order (`flex-col` vs `flex-row-reverse`) so `Viewport3D` and `CodeEditor` do not remount.
- Keep all UI copy and user communication concise and in German.

## 6. Build & Preview Verification
- After code changes, run `npm run build` (`tsc && vite build`) and ensure exit code `0`.
- When the Vite preview daemon (`npm run preview -- --port 4173 --host 0.0.0.0`) is running, restart it after building so `dist/` changes are served live, and verify `HTTP 200` on `http://localhost:4173/`.
