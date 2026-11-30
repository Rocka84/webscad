# WebSCAD — Touch-First OpenSCAD Web & Mobile App (PWA)

**WebSCAD** ist eine moderne, browserbasierte CAD-App für **Desktop und Android** (sowie iOS), mit der OpenSCAD-Modelle (`.scad`) direkt im Web und auf dem Smartphone geschrieben, in Echtzeit per Touch in 3D visualisiert, über Schieberegler angepasst und für den 3D-Druck (STL/3MF) exportiert werden können.

---

## Highlights & Features

- **🚀 Ultraschnelle Manifold-WASM-Engine**: Nutzt OpenSCAD 2026 kompiliert nach WebAssembly mit dem **Manifold**-Backend. CSG-Berechnungen dauern auf modernen Smartphones nur wenige Millisekunden statt Sekunden.
- **⚡ 60 FPS Web Worker**: Alle Render- und Berechnungsjobs laufen asynchron im Hintergrund-Thread. Die Benutzeroberfläche und die 3D-Touch-Gesten bleiben immer butterweich und frieren nie ein.
- **📱 Touch-First Code Editor**:
  - CodeMirror 6 mit Syntax-Highlighting und Zeilennummern.
  - **Spezielle Smartphone-Zusatzleiste** direkt über der Bildschirmtastatur mit Direktzugriff auf:
    `{ }`, `( )`, `[ ]`, `;`, `=`, `"`, `$fn`, `translate`, `rotate`, `cube`, `cylinder`, `sphere`, `difference`, `union`, `module`, `Tab`, `Undo`, `Redo`.
  - Nie wieder mühsam auf der Bildschirmtastatur nach Sonderzeichen suchen!
- **📐 Touch 3D-Viewport (Three.js)**:
  - 1-Finger-Drehung (Orbit) mit sanfter Trägheitsdämpfung.
  - 2-Finger-Pinch zum Zoomen.
  - 2-Finger-Verschiebung (Pan).
  - Schnellansichten: **ISO**, **OBEN**, **VORN**, **SEITE** und automatische Modellzentrierung.
  - Umschaltbares Druckbett-Raster (XY-Ebene) und Drahtgitter/Kanten-Modus.
- **🎛️ Parametrischer Touch-Customizer mit OpenSCAD-Profilen (JSON)**:
  - Voll kompatibel zu OpenSCADs `parameterSets`-JSON-Schema (`<datei>.json`).
  - **"Design Defaults"**: Setzt alle Variablen mit einem Klick auf die ursprünglichen Quellcode-Werte zurück.
  - **Profile erstellen & speichern**: Beliebig viele Presets direkt in der WebSCAD-Oberfläche anlegen, bearbeiten oder löschen.
  - **Automatischer JSON-Import**: Wird beim Öffnen einer `.scad`-Datei (oder in einem ZIP) eine dazugehörige `.json`-Datei gefunden, liest WebSCAD alle Profile sofort automatisch ein.
  - **Export / Import**: 1-Klick-Download und -Upload von OpenSCAD-kompatiblen JSON-Dateien.
  - Parst OpenSCAD-Gruppen (`/* [Gruppe] */`) und ignoriert interne Variablen unter `/* [Hidden] */`.
- **📚 Dynamisches Bibliotheks-System**:
  - Keine festen Bibliotheken im Code: Beliebige OpenSCAD-Bibliotheken können dynamisch geladen werden.
  - Erkennt fehlende Includes (wie `include <Chamfers-for-OpenSCAD/Chamfer.scad>`) und lädt sie mit einem Klick über das weltweite jsDelivr-CDN direkt von GitHub nach.
  - Persistiert alle Bibliotheken in der Browser-Datenbank (`IndexedDB`) für vollständige Offline-Nutzung.
  - Eigene Bibliotheken können als Einzeldateien oder ganze Ordner importiert werden.
- **📂 Google Drive & Komplexe Projekte (ZIP & Ordner)**:
  - Öffne komplexe OpenSCAD-Projekte mit Unterordnern und relativen Pfaden (`include <sub/part.scad>`).
  - **ZIP-Import**: Öffne `.zip`-Archive direkt aus **Google Drive** oder lokal – WebSCAD entpackt alle Dateien im Arbeitsspeicher und rekonstruiert die Verzeichnisstruktur.
  - **Ordner-Import**: Wähle auf Desktop oder unterstützen Browsern direkt ganze Ordner (`webkitdirectory`).
- **📦 3D-Druck Export & Android Web Share**:
  - Direkter Export als `.stl`, `.3mf` und `.scad`.
  - Android Share-Funktion: Exportierte STL-Dateien können mit einem Klick direkt an Slicer-Apps (z.B. Bambu Handy, OctoPrint, Mainsail, Creality Cloud) oder Messenger geteilt werden.
- **📶 100% Offline PWA**:
  - Service Worker cached die App und die OpenSCAD-WASM-Binaries lokal.
  - Lässt sich im Android Chrome Browser über **"App installieren"** oder **"Zum Startbildschirm hinzufügen"** wie eine native Android-App im echten Vollbildmodus ohne Browserleisten installieren.

---

## Schnellstart

### 1. Entwicklungsserver starten
```bash
npm run dev
```
Der Server lauscht auf allen Netzwerk-Schnittstellen (`0.0.0.0:5173`).

### 2. Auf dem Android-Smartphone aufrufen
1. Verbinde das Smartphone mit demselben WLAN.
2. Öffne im Browser (z.B. Chrome auf Android) die angezeigte Netzwerk-Adresse (z.B. `http://192.168.178.43:5173/`).
3. Tippe im Chrome-Menü (3 Punkte oben rechts) auf **"App installieren"** bzw. **"Zum Startbildschirm hinzufügen"**.
4. Jetzt hast du WebSCAD als eigenständige App auf deinem Homescreen!

### 3. Produktions-Build erstellen
```bash
npm run build
```
Der Build erzeugt optimierte statische Dateien im Ordner `dist/` inklusive vorkonfiguriertem Service Worker (`sw.js`).

---

## Projektstruktur

```
openscad/
├── public/
│   ├── icon-192.png              # PWA App-Icon (192x192)
│   ├── icon-512.png              # PWA App-Icon (512x512)
│   └── openscad/
│       ├── openscad.js           # Emscripten JS Glue
│       ├── openscad.wasm         # OpenSCAD 2026 WASM Binary (11 MB)
│       └── fonts/                # Liberation Fonts für text() Unterstützung
├── src/
│   ├── components/
│   │   ├── CodeEditor.tsx        # CodeMirror 6 Editor
│   │   ├── MobileKeyboardToolbar.tsx # Spezial-Tastenleiste über der Tastatur
│   │   ├── Viewport3D.tsx        # Three.js Touch 3D Canvas
│   │   ├── Customizer.tsx        # Parametrische Regler & Schalter
│   │   ├── Header.tsx            # Obere Aktionsleiste & Export-Menü
│   │   ├── ConsoleDrawer.tsx     # Ausklappbare Konsole & Fehleranzeige
│   │   └── TemplatesModal.tsx    # Vorlagen- und Projektverwaltung
│   ├── data/
│   │   └── templates.ts          # Vordefinierte CAD-Modelle
│   ├── services/
│   │   └── openscad.ts           # Service-Wrapper für den Web Worker
│   ├── workers/
│   │   └── openscad.worker.ts    # Web Worker für WASM Manifold Rendering
│   ├── App.tsx                   # Haupt-Layout mit mobiler Tab-Bar
│   ├── main.tsx                  # React Einstiegspunkt
│   └── index.css                 # Safe-Area Insets & Tailwind 4 Stile
├── ARCHITECTURE.md               # Technische Architektur-Dokumentation
└── AGENT_GUIDE.md                # Spezieller Leitfaden für KI-Agenten
```
