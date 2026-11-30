# Technische Architektur — WebSCAD

Dieses Dokument beschreibt die Architektur, Datenflüsse und technischen Designentscheidungen von **WebSCAD**.

---

## 1. Systemübersicht

```mermaid
flowchart TD
    subgraph BrowserMainThread ["Browser Main Thread (React 19 + Three.js)"]
        UI["UI Layout (App.tsx)"]
        Editor["CodeMirror 6 Editor"]
        Toolbar["MobileKeyboardToolbar"]
        Customizer["Parametric Customizer"]
        Canvas["Viewport3D (Three.js WebGL2)"]
        Service["OpenSCAD Service (openscad.ts)"]
    end

    subgraph WorkerThread ["Web Worker Thread (openscad.worker.ts)"]
        WASM["OpenSCAD 2026 WASM"]
        Manifold["Manifold 3D Engine"]
        MEMFS["Emscripten Virtual FS"]
    end

    subgraph OSIntegration ["Android & Browser Schnittstellen"]
        PWA["Service Worker (CacheStorage)"]
        ShareAPI["Web Share API (Android Intent)"]
        Storage["LocalStorage / IndexedDB"]
    end

    Toolbar -->|Snippet Insertion| Editor
    Editor -->|Code Change| UI
    Customizer -->|Parameter Updates| Editor
    UI -->|Compile Command| Service
    Service -->|postMessage(code)| WorkerThread
    WASM -->|CSG Operations| Manifold
    Manifold -->|Mesh Output| MEMFS
    WorkerThread -->|postMessage Transferable(ArrayBuffer)| Service
    Service -->|STLLoader Parse| Canvas
    UI -->|Export/Share| ShareAPI
    UI <--> Storage
    PWA -.->|Offline Assets & WASM| BrowserMainThread
```

---

## 2. OpenSCAD WASM & Web Worker

### Warum ein Web Worker & WebAssembly.Module Caching?
OpenSCAD-Kompilierungen können bei komplexen Modellen CPU-intensiv sein. Würde OpenSCAD im Haupt-Thread laufen, würde die Benutzeroberfläche einfrieren, Berührungsgesten würden stocken und der Browser könnte eine "Seite reagiert nicht"-Warnung anzeigen.
Im Web Worker (`src/workers/openscad.worker.ts`) läuft die Ausführung vollständig entkoppelt:
- **WASM Module Caching**: Das OpenSCAD WASM-Binary (`openscad.wasm`) wird einmalig mit `WebAssembly.compileStreaming()` kompiliert. Für jeden Render-Aufruf wird daraus in ~10ms eine frische Emscripten-Instanz via `instantiateWasm` instantiiert. Dies verhindert das bekannte Emscripten-Problem `Error: program has already aborted!`, da OpenSCADs C-`main()` nach dem ersten Aufruf terminiert.
- **Zero-Copy Transfer**: Das Ergebnis-Array (`ArrayBuffer`) wird über Transferable Objects (`[buffer]`) ohne Kopier-Overhead direkt in den Haupt-Thread transferiert.
- **Manifold Backend**: Standardmäßig wird das Flag `--backend=manifold` übergeben. Manifold führt CSG-Booleans mit bis zu 100-facher Geschwindigkeit im Vergleich zu klassischem CGAL aus.

---

## 3. Touch-3D-Rendering mit Three.js

OpenSCAD verwendet ein **rechtshändiges Koordinatensystem, bei dem die Z-Achse nach oben zeigt** ($Z = Up$).
Three.js verwendet standardmäßig $Y = Up$.
In `src/components/Viewport3D.tsx` wird die Kamera und die Szene an die OpenSCAD-Konvention angepasst:
```typescript
camera.up.set(0, 0, 1); // Z ist in OpenSCAD OBEN!
grid.rotation.x = Math.PI / 2; // Gitter liegt in der XY-Ebene (Z = 0)
```

### Touch Gesten:
- **OrbitControls Damping**: `controls.enableDamping = true` mit `dampingFactor = 0.08` sorgt für eine natürliche Trägheit beim Scrollen/Drehen mit dem Daumen.
- **EdgesGeometry Overlay**: Für den typischen CAD-Look werden Kanten mit `EdgesGeometry(geometry, 28)` extrahiert und als feine dunkle Linien über das Mesh gelegt.

---

## 4. Mobile Code Editing & Screen Ergonomie

Ein zentrales Problem mobiler CAD-Apps ist das Tippen von C-artigem Code auf Touch-Tastaturen.
- **MobileKeyboardToolbar**: Platziert eine scrollbare Reihe von Shortcut-Buttons direkt oberhalb der Soft-Tastatur. Die Buttons nutzen `onPointerDown={(e) => e.preventDefault()}`, damit der Fokus und der Cursor im Editor erhalten bleiben, während Zeichen eingefügt werden.
- **View Modes**:
  - `split`: 45% 3D Viewport, 55% Editor (optimal zum schnellen Verifizieren).
  - `code`: 100% Editor (maximaler Platz, wenn die Bildschirmtastatur geöffnet ist).
  - `3d`: 100% Viewport (zum Prüfen und Präsentieren).
  - `customizer`: Schieberegler für schnelle Parameter-Anpassungen.

---

## 5. PWA & Offline-Fähigkeit

Die `vite-plugin-pwa` Konfiguration in `vite.config.ts`:
- Cached alle Anwendungsressourcen inklusive der `openscad.wasm` (11 MB) via Workbox (`maximumFileSizeToCacheInBytes: 25 * 1024 * 1024`).
- Ermöglicht vollständigen Offline-Betrieb im Flugmodus oder in der Werkstatt ohne Internet.
